// Meals built from ingredients: the choices are complete, sizes scale, the energy adds up, every drawing is sound.
import { MEALS, FOODS, SIZES, newBuild, buildItems, portion, drawMeal, drawFood, foodName, mealName } from "../src/mealbuild.js";
import { mealKcal } from "../src/foods.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const kcal = (b) => mealKcal(buildItems(b, "en")).kcal, used = new Set();
for (const [id, m] of Object.entries(MEALS)) {
  ok(new Set(m.i.map(([k]) => k)).size === m.i.length, id + " lists each ingredient once");
  for (const l of ["en", "pt", "de"]) ok(mealName(id, l), id + " named in " + l);
  for (const [k, g] of m.i) { used.add(k); ok(FOODS[k], `${id}: ${k} exists`); ok(g > 0, `${id}: ${k} weighs something`); }
  const b = newBuild(id), by = Object.fromEntries(Object.keys(SIZES).map((s) => [s, kcal({ ...b, size: s })]));
  ok(by.s < by.m && by.m < by.l, id + " grows with its size", JSON.stringify(by));
  ok(by.m > 60 && by.m < 1100, id + " is a believable medium meal", by.m);
  console.log(id.padEnd(10), by.s, by.m, by.l);
  for (const size of Object.keys(SIZES)) for (const n of [0, 1, 4]) { const t = drawMeal({ ...b, size, n: Object.fromEntries(m.i.map(([k]) => [k, n])), own: n ? [{ name: "x", grams: 10, kcal100: 10 }] : [] }); ok(!/NaN|undefined|Infinity/.test(t), `${id} draws, ${size} ${n}`); }
}
for (const [k, f] of Object.entries(FOODS)) { ok(used.has(k), k + " is used in a meal"); ok(f[0].length === 3 && f[0].every(Boolean), k + " in three languages"); ok(f[1] >= 0 && f[1] <= 900, k + " kcal"); ok(!/NaN|undefined/.test(drawFood(k)), k + " draws"); }
const b = newBuild("burger"), before = kcal(b); b.n.cheese++;
ok(kcal(b) - before === Math.round(40 * 4.02) - Math.round(20 * 4.02), "one more cheese adds one cheese", kcal(b) - before);
b.n.cheese = 0; ok(!buildItems(b, "en").some((i) => i.name === foodName("cheese", "en")), "none is left out of the log");
b.own.push({ name: "Something", grams: 50, kcal100: null }); ok(mealKcal(buildItems(b, "de")).complete === false, "a food without energy leaves the total partial");
ok(portion("burger", "beef", "l") === 155 && portion("burger", "mustard", "s") === 5, "portions are round numbers");
if (bad) { console.error(bad + " FAILED"); process.exit(1); } console.log("mealbuild: ok");
