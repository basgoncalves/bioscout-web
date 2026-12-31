// Exercise help: every movement in the menu has a drawing and words in three languages, and nothing draws badly.
import { readFileSync } from "node:fs";
import { MOVES, drawMove, frameCount } from "../src/movedraw.js";
import { MOVE_TEXT, moveText } from "../src/movetext.js";
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.error("FAIL", m); } };
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8"), sel = html.slice(html.indexOf('<select id="activity">')).split("</select>")[0];
const ids = [...sel.matchAll(/<option value="(\w+)"( data-plane="fe")?/g)].map((m) => (m[2] ? m[1] + "_fe" : m[1])).filter((v) => !["generic", "auto"].includes(v));
ok(ids.length > 25, "menu read");
for (const id of ids) {
  ok(MOVES[id], id + " has a drawing"); if (!MOVES[id]) continue;
  const n = frameCount(id); ok(n >= 3 && n <= 5, id + " has 3 to 5 frames");
  for (let u = 0; u < n; u += 0.1) ok(!/NaN|undefined|Infinity/.test(drawMove(id, u)), `${id} draws at ${u.toFixed(1)}`);
  for (const l of ["en", "pt", "de"]) { ok(MOVE_TEXT[id]?.[l], `${id} ${l}`); const t = moveText(id, l); ok(t.what && t.frames.length === n && t.tips.length === 3, `${id} ${l}: ${t.frames.length} captions, ${t.tips.length} tips`); }
}
for (const id of Object.keys(MOVE_TEXT)) ok(ids.includes(id), id + " is in the menu");
if (bad) process.exit(1); console.log("movehelp: ok, " + ids.length + " movements");
