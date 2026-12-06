/**
 * builds.json: every committed build -> its commit, for the "older build"
 * picker (the service worker serves that commit's files from the repository).
 *
 *   node tools/builds_json.mjs      (run before committing a new build)
 *
 * Built from the commit messages ("V2 build 23: ..."); the build being
 * committed is not in it yet -- it is "Latest".
 */
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
/* One pass over the history of sw.js: each commit that set "const BUILD = n" is build n;
 * the commit message ("V2 build 23: ...") only names the release. */
const log = execFileSync("git", ["log", "-p", "--format=@@C %h\t%cI\t%s", "--", "sw.js"], { encoding: "utf8", maxBuffer: 1 << 28 });
const out = [], seen = new Set(); let cur = null;
for (const line of log.split("\n")) {
  if (line.startsWith("@@C ")) { cur = line.slice(4).split("\t"); continue; }
  const b = /^\+const BUILD = (\d+);/.exec(line); if (!b || !cur) continue;
  const [commit, iso, subj] = cur, m = /^(V\d+)\b/.exec(subj || ""), release = m ? m[1] : "V2";
  const key = `${release}-${b[1]}`; if (seen.has(key)) continue; seen.add(key);
  const at = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Vienna", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  out.push({ release, build: +b[1], commit, at });
}
out.sort((a, b) => a.release.localeCompare(b.release) || a.build - b.build);
writeFileSync(new URL("../builds.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(`builds.json: ${out.length} builds`);
