// Training at a glance: sets a week per muscle group, top exercises by volume, and the length of the period.
import { weeklySets, topExercises, weeksIn } from "../src/trainsummary.js";
import { bodyHeatHTML } from "../src/bodymap.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const set = (activity, reps, kg = 0, massKg = 80) => ({ activity, reps, addedKg: kg, massKg });
const list = [{ sets: [set("squat", 10), set("squat", 10), set("curl", 30, 10), set("run", 400), set("plank", 0)] }];
const w = Object.fromEntries(weeklySets(list).map((x) => [x.region, x.sets]));
ok(w.quads === 2 && w.glutes === 2 && w.biceps === 1 && w.core === 1 && w.calves === 0, "a set counts for each group; a run for none", JSON.stringify(w));
ok(weeklySets(list, 4)[0].sets === 0.5, "averaged over the weeks");
const t = topExercises(list); ok(t[0].activity === "squat" && t[0].reps === 20 && t.length === 2, "squats move the most", JSON.stringify(t));
ok(topExercises([{ sets: [set("squat", 10, 0, null)] }], 3, 80)[0].kg > 0 && topExercises([{ sets: [set("squat", 10, 0, null)] }])[0].kg === 0, "body weight from the profile, or reps alone");
ok(topExercises([{ sets: [set("curl", 10, 12)] }])[0].kg === 120 && Math.round(topExercises([{ sets: [set("deadlift", 5, 100)] }])[0].kg) === 772, "a loaded bar counts where there is no body share", JSON.stringify(topExercises([{ sets: [set("deadlift", 5, 100)] }])));
const today = new Date(2027, 0, 1), days = (...k) => new Map(k.map((x) => [x, {}]));
ok(weeksIn(days("2026-12-31"), 365, today) === 1 && weeksIn(days("2026-12-19"), 30, today) === 2 && weeksIn(days("2020-01-01"), 7, today) === 1, "weeks since the first training");
ok(!/undefined|NaN/.test(bodyHeatHTML(() => "red", true) + bodyHeatHTML(() => null)), "the figure draws");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("traintop: ok");
