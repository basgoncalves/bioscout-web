// Protein, carbs and fat: every food has them, they add up to its calories, and what is not known is said, not guessed.
import { MACRO_LIST, itemMacros, dayMacros, macrosFor, cleanMacros } from "../src/macros.js";
import { newBuild, buildItems, packMeal, unpackMeal } from "../src/mealbuild.js";
import { mealKcal } from "../src/foods.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
for (const f of MACRO_LIST) {
  ok(f.m?.length === 3 && f.m.every((v) => v >= 0 && v <= 100), f.id + " has numbers"); if (!f.m) continue;
  const k = 4 * f.m[0] + 4 * f.m[1] + 9 * f.m[2];
  ok(f.m[0] + f.m[1] + f.m[2] <= 101, f.id + " is not over 100 g");
  if (!/beer|wine/.test(f.id)) ok(Math.abs(k - f.kcal) <= Math.max(7, f.kcal * 0.08), f.id + " adds up", `${Math.round(k)} vs ${f.kcal}`);   // alcohol has calories of its own
}
const meal = (items) => ({ items, kcal: mealKcal(items).kcal });
for (const l of ["en", "pt", "de"]) { const d = dayMacros([meal(buildItems(newBuild("burger"), l))]); ok(d.unknown === 0 && d.p > 30 && d.p < 50, "a burger in " + l, JSON.stringify(d)); }
const c = { name: "grilled chicken", grams: 200, kcal100: 165 };
ok(Math.round(itemMacros(c).p) === 62, "200 g of chicken"); ok(itemMacros({ ...c, kcal100: 900 }) === null, "another food under the same name");
ok(Math.round(itemMacros({ name: "Tofu", grams: 100, kcal100: 76 }).p) === 8 && Math.round(itemMacros({ name: "Tofu", grams: 100, kcal100: 120 }).p) === 13, "the two tofus stay apart");
const d = dayMacros([meal([c, { name: "Grandma's pie", grams: 100, kcal100: 300 }]), { items: [], kcal: 250 }, { items: [{ name: "Egg", grams: null, kcal100: 143 }], kcal: null }]);
ok(d.unknown === 550 && Math.round(d.p) === 62, "unknown calories are counted apart", JSON.stringify(d));
ok(dayMacros(undefined).p === 0, "no meals");
{ // numbers typed by the person
  const o = { name: "Chantilli", grams: 50, kcal100: 293, m100: [2, 8, 28] }, x = dayMacros([meal([o])]);
  ok(x.unknown === 0 && x.f === 14 && x.p === 1, "typed numbers count", JSON.stringify(x));
  const old = { ...o }; delete old.m100; ok(dayMacros([meal([old])]).unknown === 147, "without them it is missing");
  ok(dayMacros([meal([old])], { chantilli: [2, 8, 28] }).f === 14, "typed later, they fill in meals logged before");
  const part = dayMacros([meal([{ ...o, m100: [2, null, null] }])]); ok(part.p === 1 && part.unknown === 147, "only protein typed: counted, and the rest is said to be missing");
  ok(macrosFor("banana", null, { Banana: [5, 5, 5] })[0] === 5 && macrosFor("Banana", 89)[1] === 22, "own numbers come first");
  ok(cleanMacros(["", null, undefined]) === null && cleanMacros([0, 0, 120])[2] === null, "nothing typed, or nonsense, is nothing");
  const b = newBuild("mine"); b.own.push(o); const back = unpackMeal(JSON.parse(JSON.stringify(packMeal(b, "x"))));
  ok(buildItems(back, "en")[0].m100?.join() === "2,8,28", "kept in a saved meal");
}
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("macros: ok,", MACRO_LIST.length, "foods");
