/* Read an RGB Health report back from its PDF.
 *
 * Reports made from 28 December 2026 (evening) on carry the result itself in the file's keywords. Older ones are
 * read from the page: the app always wrote them the same way (jsPDF, uncompressed), so every text has a known
 * place and size and every score is a bar of a known width, in any of the three languages. A PDF that was
 * printed or saved again by another program has lost that, and is refused rather than guessed at.
 * Everything found goes through cleanRgb like a link does. */
import { cleanRgb, decodeRgb } from "./rgbimport.js";

const MM = 72 / 25.4, H = 841.89, MAX = 6e6;
const SAID = ["You mentioned", "Referiu", "Sie haben genannt"];
const near = (a, b, d = 0.3) => Math.abs(a - b) <= d;
const cp = (s) => new TextDecoder("windows-1252").decode(Uint8Array.from(s, (c) => c.charCodeAt(0) & 255));
const unesc = (s) => cp(s.replace(/\\([0-7]{3}|.)/g, (_, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)));

/** What one page draws: texts {x, y, size, bold, t} and filled boxes {x, y, w, h}, in mm from the top left. */
function page(src) {
  const texts = [], boxes = [];
  const op = /BT\n\/F(\d+) ([\d.]+) Tf\n([\s\S]*?)\nET(?=\n|$)|([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) re\nf/g;
  for (let m; (m = op.exec(src));) {
    if (m[1]) {
      const at = /([-\d.]+) ([-\d.]+) Td/.exec(m[3]); if (!at) continue;
      const t = [...m[3].matchAll(/\(((?:\\[\s\S]|[^\\()])*)\) Tj/g)].map((x) => unesc(x[1])).join(" ");
      texts.push({ x: at[1] / MM, y: (H - at[2]) / MM, size: +m[2], bold: m[1] === "2", t });
    } else boxes.push({ x: m[4] / MM, y: (H - m[5]) / MM, w: m[6] / MM, h: -m[7] / MM });
  }
  return { texts, boxes };
}

/** "26. Dezember 2026", "26 de dezembro de 2026", "26 December 2026" -> noon that day. */
function dayOf(t) {
  const m = /^(\d{1,2})\D/.exec(t), y = /(\d{4})\s*$/.exec(t); if (!m || !y) return null;
  const low = t.toLowerCase();
  for (const l of ["en-GB", "pt-PT", "de-DE", "de-AT"]) for (let k = 0; k < 12; k++) {
    if (low.includes(new Date(2026, k, 15).toLocaleDateString(l, { month: "long" }).toLowerCase())) return new Date(+y[1], k, +m[1], 12).getTime();
  }
  return null;
}
const number = (t) => { const v = parseFloat(String(t ?? "").replace(",", ".")); return Number.isFinite(v) ? v : null; };

/** The checked result, or null when the file is not an RGB Health report. */
export function readRgbPdf(bytes, now = Date.now()) {
  const u = new Uint8Array(bytes); if (u.length < 500 || u.length > MAX) return null;
  let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  if (!s.startsWith("%PDF")) return null;
  const own = /rgbhealth:([A-Za-z0-9_-]{40,12000})/.exec(s);
  if (own) { const r = decodeRgb(own[1], now); if (r) return r; }

  const src = [...s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((m) => m[1]).find((x) => x.includes("(RGB Health) Tj"));
  if (!src) return null;
  const { texts, boxes } = page(src), at = (x, y) => texts.find((q) => near(q.x, x) && near(q.y, y));
  if (at(18, 22)?.t !== "RGB Health") return null;
  const t = dayOf(at(18, 27.5)?.t || "");
  // One area: a 42 mm grey bar, then the score drawn over it.
  const bars = boxes.map((b, i) => [b, boxes[i + 1]]).filter(([b, v]) => near(b.w, 42, 0.05) && near(b.x, 18) && v && near(v.y, b.y, 0.05) && near(v.x, 18))
    .filter(([b], i, all) => i === 0 || !near(b.y, all[i - 1][0].y, 0.05));
  if (t == null || bars.length !== 3) return null;
  const s3 = bars.map(([, v]) => (v.w < 2 ? 0 : Math.round(v.w / 42 * 9))), top = bars.map(([b]) => b.y - 3.5);
  const k = [], r = [];
  for (let i = 0; i < 3; i++) {
    const lo = top[i], big = texts.filter((q) => q.size >= 10.5 && q.bold && near(q.x, 18) && q.y > lo + 4).map((q) => q.y);
    const hi = Math.min(...(i < 2 ? [top[i + 1]] : [281]), ...big.map((y) => y - 1));
    const here = texts.filter((q) => q.y >= lo && q.y < hi), body = here.filter((q) => near(q.x, 70) && (q.size === 9 || q.size === 11)).sort((a, b) => a.y - b.y);
    const got = ["", "", ""], pairs = [];
    for (let j = 0; j + 1 < body.length; j++) if (body[j].size === 9 && body[j + 1].size === 11) pairs.push([body[j].t, body[j + 1].t]);
    if (!pairs.length) return null;
    got[2] = pairs.pop()[1];                                   // what to do next is always there, and last
    for (const [label, v] of pairs) got[pairs.length === 2 ? (v === pairs[0][1] ? 0 : 1) : SAID.includes(label) ? 0 : 1] = v;
    k.push(got);
    if (i < 2) {
      const small = here.filter((q) => q.size === 8.5 && near(q.x, 18)), head = small.find((q) => q.bold)?.t || "", cut = head.indexOf(": ");
      r.push(cut > 0 ? [head.slice(0, cut), head.slice(cut + 2), small.find((q) => !q.bold)?.t || ""] : ["", "", ""]);
    }
  }
  // Squat numbers: three in a row at 20 pt; the first version had the depth alone, at 18 pt.
  const big = (x, z) => number(texts.find((q) => near(q.x, x) && q.size === z && q.y > top[2])?.t);
  const m = { n: null, depth: big(18, 20) ?? big(70, 18), load: big(77, 20), power: big(136, 20) };
  return cleanRgb({ v: 1, t, h: "", p: at(18, 55)?.t || "", s: s3, k, r, m }, now);
}
