// The planner: what it plans fits the goal, the equipment and the day's food targets.
import * as P from "../src/program.js";
import { regionsFor } from "../src/bodymap.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
for (const s of P.SLOTS) { for (const m of P.MENU[s]) ok(P.okFoods(m), "foods of that meal", JSON.stringify(m)); ok(P.MENU[s].filter((m) => m[2]).length >= 3, s + " vegetarian"); for (const m of P.MENU[s].filter((m) => m[2])) ok(!Object.keys(m[1]).some((k) => ["chicken", "tuna", "salmon", "steak", "bolognese", "beef", "pork", "ham", "bacon", "prawns"].includes(k)), "no meat in " + s); }
for (const goal of P.GOAL_IDS) for (const kit of ["none", "bar", "gym"]) for (let n = 1; n <= 7; n++) for (const span of P.SPANS) {
  const s = { ...P.defaults(goal, span), kit, days: [0, 1, 2, 3, 4, 5, 6].slice(0, n) }, w = P.weekSessions(s), id = [goal, kit, n, span].join();
  ok(w.length === (span === "day" ? 1 : n) && w.some((x) => x.length), "sessions " + id);
  ok(w.every((x) => x.length <= 10 && x.reduce((a, i) => a + i.sets, 0) <= P.SESSION_MAX + 6 && new Set(x.map((i) => i.activity)).size === x.length && x.every((i) => P.exercisesFor(kit).includes(i.activity) && i.sets >= 1 && i.sets <= 8 && i.reps >= 1)), "limits " + id, JSON.stringify(w));
}
const gym = P.setsOf(P.weekSessions({ ...P.defaults("muscle"), kit: "gym" })); ok(Object.values(gym).every((v) => v >= 8 && v <= 24), "every muscle is trained", JSON.stringify(gym));
for (const kit of ["none", "bar", "gym"]) for (const span of ["day", "week"]) for (const r of P.TRAIN_REGIONS) { const s = { ...P.defaults("muscle", span), kit }, w = P.weekSessions(s), a = P.setsOf(w)[r]; if (P.untrained(kit).includes(r)) continue;
  for (let i = 0; i < 6; i++) P.adjust(w, r, 1, s); ok((span === "day" ? P.setsOf(w)[r] >= a + 2 : P.setsOf(w)[r] === a + 6) && w.every((x) => new Set(x.map((q) => q.activity)).size === x.length), "more " + [r, kit, span], a + " " + P.setsOf(w)[r]); for (let i = 0; i < 60; i++) P.adjust(w, r, -1, s); ok(P.setsOf(w)[r] === 0, "less, down to none " + r); }
ok(P.untrained("none").join() === "back,biceps" && !P.untrained("gym").length, "what needs equipment");
for (const diet of ["all", "veg"]) for (const [kcal, protein] of [[1700, 110], [2200, 130], [2800, 150], [3200, 160]]) for (const pick of P.weekPicks()) { const m = P.dayMenu(pick, diet, { kcal, protein }), k = m.reduce((a, x) => a + P.mealKcalOf(x), 0), p = m.reduce((a, x) => a + P.mealProteinOf(x), 0); ok(Math.abs(k / kcal - 1) < 0.05 && p > protein * 0.65, "a day's food " + [diet, kcal, protein], [k, p].map(Math.round).join()); }
const c = P.cleanSettings({ goal: "x", span: "y", days: [9, 2, 2], more: { chest: 99, core: "a" } }); ok(c.goal === "fit" && c.span === "week" && c.days.join() === "2" && c.more.chest === 15 && !("core" in c.more), "clean settings", JSON.stringify(c));
ok(P.inWeek([{ activity: "squat", sets: 5, reps: 10 }], 2)[0].reps === 12 && P.inWeek([{ activity: "squat", sets: 5, reps: 10 }], 3)[0].sets === 3, "a month");
ok(P.newItem("squat", "strength", () => ({ known: true, kg: 60 })).reps === 5 && P.newItem("pushup", "strength").reps === 8, "heavy only with a weight");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("program: ok");
