// Meals built from ingredients: the choices are complete, sizes scale, the energy adds up, every drawing is sound.
import { MEALS, FOODS, SIZES, GROUPS, MENU, newBuild, packMeal, unpackMeal, gramsOf, setGrams, sized, stepOf, buildItems, portion, drawMeal, drawFood, foodName, mealName } from "../src/mealbuild.js";
import { mealKcal } from "../src/foods.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const kcal = (b) => mealKcal(buildItems(b, "en")).kcal, used = new Set();
for (const [id, m] of Object.entries(MEALS)) {
  ok(new Set(m.i.map(([k]) => k)).size === m.i.length, id + " lists each ingredient once");
  for (const l of ["en", "pt", "de"]) ok(mealName(id, l), id + " named in " + l);
  for (const [k, g] of m.i) { used.add(k); ok(FOODS[k], `${id}: ${k} exists`); ok(g > 0, `${id}: ${k} weighs something`); }
  const b = newBuild(id), by = Object.fromEntries(Object.keys(SIZES).map((s) => [s, kcal({ ...b, size: s })]));
  if (!m.own) ok(by.s < by.m && by.m < by.l, id + " grows with its size", JSON.stringify(by));
  if (!m.own) ok(by.m > 60 && by.m < 1100, id + " is a believable medium meal", by.m);
  console.log(id.padEnd(10), by.s, by.m, by.l);
  for (const size of Object.keys(SIZES)) for (const n of [0, 1, 4]) { const t = drawMeal({ ...b, size, n: Object.fromEntries(m.i.map(([k]) => [k, n])), own: n ? [{ name: "x", grams: 10, kcal100: 10 }] : [] }); ok(!/NaN|undefined|Infinity/.test(t), `${id} draws, ${size} ${n}`); }
}
for (const [k, f] of Object.entries(FOODS)) { ok(used.has(k), k + " is used in a meal"); ok(f[0].length === 3 && f[0].every(Boolean), k + " in three languages"); ok(f[1] >= 0 && f[1] <= 900, k + " kcal"); ok(!/NaN|undefined/.test(drawFood(k)), k + " draws"); }
const b = newBuild("burger"), before = kcal(b); b.n.cheese++;
ok(kcal(b) - before === Math.round(40 * 4.02) - Math.round(20 * 4.02), "one more cheese adds one cheese", kcal(b) - before);
b.n.cheese = 0; ok(!buildItems(b, "en").some((i) => i.name === foodName("cheese", "en")), "none is left out of the log");
b.own.push({ name: "Something", grams: 50, kcal100: null }); ok(mealKcal(buildItems(b, "de")).complete === false, "a food without energy leaves the total partial");
ok(portion("burger", "beef", "l") === 155 && portion("burger", "mustard", "s") === 5, "portions are round numbers");
{ // the empty plate holds every food once, and a meal of one's own comes back as it was saved
  const all = Object.values(GROUPS).flat(); ok(new Set(all).size === all.length, "a food is in one group only");
  ok(Object.keys(FOODS).every((k) => all.includes(k)), "every food can go on the plate", Object.keys(FOODS).filter((k) => !all.includes(k)).join());
  ok(!MENU.includes("mine") && MENU.length === 12, "the plate is not among the ready meals");
  const p = newBuild("mine"); ok(buildItems(p, "en").length === 0 && kcal(p) === null, "it starts empty");
  p.n.chicken = 1; p.n.rice = 2; p.size = "l"; p.own.push({ name: "Bolo", grams: 60, kcal100: 380 });
  const back = unpackMeal(JSON.parse(JSON.stringify(packMeal(p, "  Lunch at work ", null))));
  ok(back.name === "Lunch at work" && back.mid && kcal(back) === kcal(p) && back.size === "l", "saved and opened again", kcal(back));
  ok(unpackMeal({ meal: "gone" }) === null && unpackMeal({ meal: "burger", n: { beef: 99, zzz: 2 }, size: "xxl" }).n.beef === 4, "damaged or newer records do no harm");
}
{ // grams set by hand
  const p = newBuild("mine"); setGrams(p, "steak", 160); ok(p.n.steak === 1 && p.g.steak === undefined, "one portion is one portion");
  setGrams(p, "steak", 215); ok(gramsOf(p, "steak") === 215 && buildItems(p, "en")[0].grams === 215, "any number of grams");
  ok(kcal(p) === Math.round(215 * 2.2), "the energy follows", kcal(p)); ok(gramsOf(sized(p, "l"), "steak") === 301 && gramsOf(p, "steak") === 215, "a size change scales them, on a copy");
  ok(gramsOf(unpackMeal(JSON.parse(JSON.stringify(packMeal(p, "x")))), "steak") === 215, "and they are kept with the meal");
  setGrams(p, "steak", 900); ok(p.n.steak === 4 && gramsOf(p, "steak") === 900, "more than four portions"); setGrams(p, "steak", 0); ok(!buildItems(p, "en").length, "none");
  p.own = [{ name: "Pizza", grams: 350, kcal100: 265, dish: "pizza" }, { name: "Bolo", grams: 60, kcal100: 300 }]; ok(sized(p, "l").own.map((o) => o.grams).join() === "490,60" && unpackMeal(packMeal(p, "x")).own[0].dish === "pizza", "a dish from a photo has sizes, a typed food does not");
  ok(stepOf(8) === 1 && stepOf(20) === 5 && stepOf(160) === 10, "steps suit the amount");
}
if (bad) { console.error(bad + " FAILED"); process.exit(1); } console.log("mealbuild: ok");
