// sessionsummary.js gathers the same trial files as the Python bioscout did for <session>/summary.html.
//   node tests/test_sessionsummary.mjs [session folder]     (default: ../bioscout/example_data/orthoload/simulations/H1_orthoload/11_05_06)
// Skips (exit 0) when the session or its summary.html is not there.
import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { fileURLToPath } from "node:url";
import { collectSession, parseSto } from "../src/sessionsummary.js";
const here = path.dirname(fileURLToPath(import.meta.url));
const ses = path.resolve(process.argv[2] || path.join(here, "../../bioscout/example_data/orthoload/simulations/H1_orthoload/11_05_06"));
if (!fs.existsSync(path.join(ses, "summary.html"))) { console.log("skipped: no", path.join(ses, "summary.html")); process.exit(0); }
const byPath = new Map();
(function walk(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
  if (e.isDirectory()) { if (e.name !== "Geometry" && e.name !== "4_outputs") walk(p, r); } else if (/\.(sto|mot|xml|yaml|csv|md)$/i.test(e.name)) byPath.set(r, { name: e.name, lastModified: fs.statSync(p).mtimeMs, text: async () => fs.readFileSync(p, "utf8") }); } })(ses, "");
const t0 = Date.now(), D = await collectSession(byPath, "", { plain: true, dirName: path.basename(ses) });
console.log(`collected ${D.trials.length} runs of ${D.iterations.length} iterations in ${((Date.now() - t0) / 1000).toFixed(1)} s; skipped ${D.skipped.length}`);
const html = fs.readFileSync(path.join(ses, "summary.html"), "utf8"), m = html.match(/<script type=text\/plain id=data>([\s\S]*?)<\/script>/);
const P = JSON.parse(m[1].replace(/<#!\//g, "</"));
let bad = 0; const fail = (s) => { bad++; if (bad < 25) console.log("  DIFF", s); };
if (P.side !== D.side) fail(`side ${P.side} vs ${D.side}`);
const pi = P.iterations.map((i) => i.name), di = D.iterations.map((i) => i.name);
for (const n of pi) if (!di.includes(n)) fail(`iteration ${n} missing`);
let cmp = 0, vals = 0, stale = 0;
const built = fs.statSync(path.join(ses, "summary.html")).mtimeMs;
for (const pt of P.trials) {
  let newest = 0; for (const [p, fl] of byPath) if (p.startsWith(`3_iterations/${pt.it}/${pt.trial}/`) || p.startsWith(`2_experimental/${pt.trial}/`)) newest = Math.max(newest, fl.lastModified);
  if (newest > built) { stale++; continue; }          // re-run after summary.html was written: nothing to compare with
  const dt = D.trials.find((x) => x.it === pt.it && x.trial === pt.trial); if (!dt) { fail(`run ${pt.it}/${pt.trial} missing`); continue; }
  if (dt.task !== pt.task) fail(`${pt.it}/${pt.trial} task ${pt.task} vs ${dt.task}`);
  const pd = JSON.parse(zlib.inflateSync(Buffer.from(pt.z, "base64")).toString());
  if (Math.abs((pd.mass || 0) - dt.mass) > 1e-9) fail(`${pt.it}/${pt.trial} mass`);
  if (JSON.stringify(pd.emgMap) !== JSON.stringify(dt.emgMap)) fail(`${pt.it}/${pt.trial} emgMap`);
  const pk = Object.keys(pd.files).sort(), dk = Object.keys(dt.files).sort();
  const extra = dk.filter((k) => !pk.includes(k) && !k.endsWith("_contrib.sto"));   // Python leaves a contributions file out when it cannot read it
  if (pk.some((k) => !dk.includes(k)) || extra.length) fail(`${pt.it}/${pt.trial} files: only in summary.html [${pk.filter((k) => !dk.includes(k))}] only here [${dk.filter((k) => !pk.includes(k))}]`);
  for (const k of pk) { if (!dt.files[k] || k === "emg.mot") continue; cmp++;
    const a = parseSto(pd.files[k]), b = parseSto(dt.files[k]); if (!a || !b) continue;
    if (a.n !== b.n) { fail(`${pt.it}/${pt.trial}/${k} rows ${a.n} vs ${b.n}`); continue; }
    for (const c of a.names) { const x = a.cols[c], y = b.cols[c]; if (!y) { fail(`${pt.it}/${pt.trial}/${k} column ${c} missing`); break; }
      let worst = 0; for (let i = 0; i < x.length; i++) { vals++; const e = Math.abs(x[i] - y[i]) / Math.max(1, Math.abs(x[i])); if (e > worst) worst = e; }
      if (worst > 2e-3) { fail(`${pt.it}/${pt.trial}/${k} ${c}: rel diff ${worst.toExponential(2)}`); break; } }
    for (const c of b.names) if (!a.cols[c]) { fail(`${pt.it}/${pt.trial}/${k} extra column ${c}`); break; } }
}
console.log(`compared ${cmp} files, ${vals} values against summary.html (${P.trials.length - stale} of ${P.trials.length} runs; ${stale} re-run since it was written)`);
if (bad) { console.log(`${bad} difference(s)`); process.exit(1); }
console.log("all passed");
