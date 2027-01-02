// Muscle work: what the muscles do adds up to the weight that was lifted, and a filmed set agrees with the worked-out one.
import { repWork, waveWork, muscleVolume, shareForces, WORK_REGIONS, sessionLevel } from "../src/musclework.js";
import { REGION_EXERCISES } from "../src/bodymap.js";
import { readFileSync } from "node:fs";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const net = (w) => Object.values(w).reduce((a, [c, e]) => [a[0] + c, a[1] + e], [0, 0]), near = (a, b, p) => Math.abs(a - b) <= p * b;
// What a muscle lengthens on the way up it gives back: concentric and eccentric are equal when there is no speed.
for (const a of ["squat", "slsquat", "lunge", "deadlift", "cmj", "sj", "bridge", "kickback", "heelraise", "pushup", "dip", "ohpress", "raise", "pullup", "row", "curl"]) {
  const w = repWork(a, 75, 1.75, 20), [c, e] = net(w); ok(c > 5 && Math.abs(c - e) < 1e-6 && Object.values(w).flat().every((v) => v >= 0 && Number.isFinite(v)), a, JSON.stringify(w));
  ok(net(repWork(a, 75, 1.75, 40))[0] > c, a + ": more weight, more work");
}
ok(near(net(repWork("curl", 75, 1.75, 20))[0], (20 + 0.03 * 75) * 9.80665 * 0.24 * 1.75, 0.03), "a curl is the weight times its rise");
ok(near(net(repWork("pullup", 75, 1.75, 0))[0], 75 * 9.80665 * 0.3 * 1.75, 0.03), "a pull-up too");
ok(repWork("run", 75, 1.75) === null && repWork("plank", 75, 1.75) === null, "no work worked out for a run or a hold");
const F = shareForces([{ f: 1000 }, { f: 2000 }, { f: 500 }], [[0.04], [0.04], [-0.04]], [60]); ok(near(F[0] * 0.04 + F[1] * 0.04, 60, 1e-3) && F[2] === 0 && near(F[1], 4 * F[0], 1e-6), "forces balance the moment; nothing pushes", F.join());
const M = JSON.parse(readFileSync(new URL("../src/demoathlete.js", import.meta.url), "utf8").match(/const MEASURED = (\{.*\});/)[1]);
const film = waveWork(M.squat.wave), calc = repWork("squat", 63, 1.68, 0); ok(near(net(film)[0], net(calc)[0], 0.2), "a filmed squat and the worked-out one agree", [net(film)[0], net(calc)[0]].join());
ok(film.quads[0] > film.glutes[0] && calc.quads[0] > calc.glutes[0] && calc.glutes[0] > calc.hamstrings[0], "in the same order");
const v = muscleVolume([{ activity: "squat", sets: 3, reps: 10, kg: 40 }, { activity: "plank", sets: 2, reps: 1 }, { activity: "walk", reps: 20 }], { massKg: 75, heightM: 1.75 }), one = repWork("squat", 75, 1.75, 40);
ok(v.rows[0].region === "quads" && near(v.rows[0].con, one.quads[0] * 30, 1e-9) && near(v.rows[0].total, v.rows[0].con + v.rows[0].ecc, 1e-9) && v.sets === 3, "sets times reps"); ok(v.holds.join() === "plank" && v.left.join() === "walk", "holds and walks are named, not counted");
ok(muscleVolume([{ activity: "squat", reps: 5, addedKg: 0, massKg: 63, wave: M.squat.wave }]).measured === 1 && muscleVolume([]).rows.every((r) => r.total === 0) && v.rows.length === WORK_REGIONS.length, "measured sets, and nothing at all");
for (const r of WORK_REGIONS) if (!["adductors", "core"].includes(r)) ok(REGION_EXERCISES[r].some((a) => repWork(a, 75, 1.75, 20)?.[r]?.[0] > 0), r + " is trained by something");
// The scale: many light sets are overload for the muscle they are for, not for its helpers; a normal session is optimal.
const eq = (l) => Object.fromEntries(muscleVolume(l, { massKg: 82, heightM: 1.81 }).rows.map((r) => [r.region, sessionLevel(r.eq)]));
const kb = eq([{ activity: "kickback", sets: 25, reps: 20, kg: 0 }, { activity: "bridge", sets: 3, reps: 10, kg: 0 }]); ok(kb.glutes === "Over" && kb.quads === "Low" && kb.calves === "None" && kb.chest === "None", "25 x 20 kick backs", JSON.stringify(kb));
ok(eq([{ activity: "squat", sets: 4, reps: 8, kg: 80 }, { activity: "lunge", sets: 3, reps: 10, kg: 20 }]).quads === "Good" && eq([{ activity: "squat", sets: 3, reps: 10, kg: 0 }]).quads === "Low" && eq([{ activity: "pushup", sets: 12, reps: 12 }]).chest === "Much" && eq([{ activity: "squat", sets: 5, reps: 5, kg: 140 }]).quads === "Low", "load changes the work, not the number of sets");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("musclework: ok");
