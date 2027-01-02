// Planning by body part: what is suggested, in which order, and with which sets, reps and load.
import { suggestFor, lastDose } from "../src/plans.js";
import { REGION_EXERCISES } from "../src/bodymap.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const ids = (p, a) => suggestFor(p, REGION_EXERCISES, a).map((x) => x.activity);
ok(ids(["quads"])[0] === "squat" && ids([]).length === 0, "one part, its main movement first");
const two = ids(["chest", "triceps"]); ok(two[0] === "pushup" && two[1] === "dip" && new Set(two).size === two.length, "what trains both comes first, once", two.join());
ok(ids(["chest"], ["squat"]).length === 0, "only what the sport offers");
const s = (started, ...sets) => ({ started, sets: sets.map(([reps, addedKg, assess]) => ({ activity: "squat", reps, addedKg, assess })) });
const q = lastDose([s("2027-01-01", [8, 40], [8, 42.5], [6, 42.5]), s("2026-12-01", [20, 0]), s("2027-01-02", [3, 0, "squat"])], "squat");
ok(q.sets === 3 && q.reps === 8 && q.kg === 42.5 && q.known, "as the last training, not the assessment after it", JSON.stringify(q));
ok(lastDose([], "plank").reps === 1 && lastDose([], "curl").reps === 10, "a start for something new");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("plansuggest: ok");
