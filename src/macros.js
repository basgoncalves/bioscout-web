/* Protein, carbohydrate and fat of what was eaten. The food log keeps a name, grams and kcal per 100 g; the grams of
 * each come from here, by name, in whatever language it was logged. [protein, carbs, fat] in g per 100 g: generic and
 * rounded, like the calories in mealbuild.js, foodlook.js and foods.js. A food that is not here is never guessed: its
 * calories are returned as `unknown`, for the page to say so. */
import { FOODS } from "./mealbuild.js";
import { DISHES } from "./foodlook.js";
import { DEFAULT_FOODS, itemKcal } from "./foods.js";
const INGREDIENTS = {
  bun: [9, 48, 4.5], bread: [9, 49, 3.2], wholemeal: [12, 41, 3.5], tortilla: [8, 51, 8], beef: [26, 0, 17], crispy: [18, 16, 13.5], chicken: [31, 0, 3.6], veggie: [15, 12, 8],
  steak: [27, 0, 12.5], pork: [27, 0, 14], salmon: [20, 0, 13.5], tofu: [13, 2, 7], tuna: [26, 0, 1], kebab: [20, 4, 13], ham: [19, 2, 4.5], bacon: [34, 1, 40], egg: [12.6, 0.7, 9.7], meatballs: [15, 8, 14],
  prawns: [23, 0.2, 0.6], cheese: [24, 2, 33], mozzarella: [22, 2, 20.5], feta: [14, 4, 21], parmesan: [36, 3, 27], lettuce: [1.4, 2, 0.2], rocket: [2.6, 2.5, 0.6], spinach: [2.9, 2, 0.4], tomato: [0.9, 3.3, 0.2],
  onion: [1.1, 8.6, 0.1], pickles: [0.5, 2.2, 0.2], cucumber: [0.7, 2.8, 0.1], mushrooms: [3.1, 2, 0.3], peppers: [1, 5, 0.3], olives: [1, 4, 14], corn: [3.3, 17, 1.4], carrot: [0.9, 9, 0.2], broccoli: [2.8, 5, 0.4],
  veg: [2.4, 7.5, 0.4], avocado: [2, 6, 14.7], pineapple: [0.5, 12, 0.1], jalapeno: [0.9, 5.5, 0.4], ketchup: [1.2, 26, 0.1], mayo: [1, 1.5, 75], mustard: [4, 5, 3.4], yogsauce: [3.5, 6, 5.8], bbq: [0.8, 41, 0.6],
  butter: [0.9, 0.1, 81], hummus: [8, 14, 17], salsa: [1.5, 5.5, 0.2], sour: [2.4, 4.6, 19], dressing: [0.8, 9, 34.5], oil: [0, 0, 100], soy: [8, 5, 0.1], gravy: [1.7, 6, 2.7], fries: [3.4, 40, 15], croutons: [12, 64, 11.5],
  nuts: [18, 17, 53], seeds: [20, 20, 46], dough: [8, 50, 3.5], tomsauce: [1.4, 7, 1.2], salami: [22, 2, 38], leaves: [1.5, 2.2, 0.2], pasta: [5.8, 31, 0.9], bolognese: [7, 6, 6.4], cream: [3, 7, 16.5], pesto: [5, 6, 46],
  rice: [2.7, 28, 0.3], quinoa: [4.4, 21, 1.9], beans: [8.8, 22, 0.6], edamame: [12, 9, 5], chickpeas: [8.9, 26, 2.6], lentils: [9, 19, 0.4], potatoes: [1.9, 19, 0.1], bready: [9, 48, 3.3], oats: [13, 67, 6.5], greek: [9, 3.9, 5],
  milk: [3.5, 4.8, 1.8], granola: [10, 62, 18], banana: [1.1, 22, 0.3], berries: [0.8, 11, 0.4], apple: [0.3, 13, 0.2], honey: [0.3, 76, 0], pb: [24, 21, 49], choc: [6, 54, 33], protein: [78, 8, 4], juice: [0.7, 10, 0.2],
  mango: [0.8, 14, 0.4], broth: [1, 1, 0.3], noodles: [4.5, 25, 2], creamy: [2.4, 4, 19],
};
const WHOLE = {
  pizza: [11, 32, 10], hamburger: [13, 24, 11], hotdog: [10, 20, 15.5], sausage: [14, 2, 25], sandwich: [11, 27, 10.5], burrito: [8.5, 22, 7.5], tacos: [10, 20, 10.5], nachos: [7, 30, 17], quesadilla: [13, 24, 14.5], falafel: [13, 32, 17],
  lasagna: [8, 11.5, 6.3], mac: [7, 18.5, 7], carbonara: [8.5, 21, 8], gnocchi: [4, 31, 1], ravioli: [7, 23, 5.5], risotto: [3.7, 21, 4.5], paella: [8.5, 18, 4.9], friedrice: [5.5, 24, 5], curry: [8.5, 8, 7], ramen: [4.7, 10.5, 2.7],
  pho: [4.2, 8, 1.2], padthai: [7.5, 22, 5.2], sushi: [6, 26, 2.3], sashimi: [21, 0, 6], poke: [8, 15, 4.2], dumplings: [8, 24, 8], springrolls: [5.5, 25, 12], bibimbap: [6.5, 16, 3.8], soup: [1.5, 7, 1.2], creamsoup: [1.8, 7, 5.5], miso: [2.3, 3.5, 1.2],
  chili: [8, 8, 5], stew: [8, 7.5, 5.2], fishfillet: [22, 0, 2.4], friedfish: [9.5, 22, 11.5], calamari: [15, 9, 8.8], mussels: [16, 5, 3], cod: [11, 9.5, 7.5], schnitzel: [20, 13, 13], roast: [27, 0, 10], ribs: [23, 2, 21], wings: [25, 2, 18], roastchicken: [26, 0, 12.3],
  mash: [2, 15.5, 4], bakedpot: [2.5, 21, 0.1], wedges: [2.5, 22, 5.5], onionrings: [4.5, 38, 18], caesar: [7.5, 7, 11.5], greeksalad: [3.3, 4.5, 8.3], caprese: [8.5, 3, 11.7], potsalad: [2.2, 14, 8.9], coleslaw: [1.1, 9, 12.3],
  omelette: [10.8, 1, 12], benedict: [11, 11, 15.8], scrambled: [10.5, 1.8, 11.2], pancakes: [6.4, 28, 9.7], waffles: [7.5, 33, 14], frenchtoast: [7.7, 25, 11], crepes: [6.7, 27, 10], croissant: [8.2, 46, 21], garlicbread: [8.5, 42, 16.5], pretzel: [8.5, 58, 3.5],
  cake: [5, 52, 15.5], cheesecake: [5.8, 26, 21.5], pie: [2, 34, 10.8], brownie: [5, 54, 21.5], cookies: [6, 65, 21.5], doughnut: [5.5, 48, 23], muffin: [5.5, 50, 17.5], icecream: [3.6, 24, 10.5], custard: [4, 25, 14.8], mousse: [5, 27, 19], churros: [4.5, 46, 22], pudding: [2.8, 19, 14.8],
  nata: [5, 38, 14.3], whipped: [2.2, 8, 29], strawberries: [0.7, 7.5, 0.3], grapes: [0.7, 17, 0.2], orange: [0.9, 11.5, 0.1], melon: [0.8, 7.5, 0.2], fruitsalad: [0.7, 13, 0.2], beer: [0.5, 3.5, 0], wine: [0.1, 2.6, 0], cola: [0, 10.6, 0], latte: [3, 4.5, 1.6],
  beets: [1.3, 9, 3], asparagus: [2.4, 2.5, 0.2], greenbeans: [1.9, 6, 0.2], peas: [5.4, 13, 0.4], cauli: [1.9, 4, 0.3], sweetpot: [1.8, 24, 2], eggplant: [1.3, 6.5, 4.3], cheeseboard: [23, 2, 30], chips: [6.5, 52, 33], popcorn: [10, 64, 11.5],
};
const TABLE = {
  "Oats": [13, 67, 6.5], "Rice, cooked": [2.7, 28, 0.3], "Pasta, cooked": [5.8, 31, 0.9], "Bread, white": [9, 49, 3.2], "Bread, wholemeal": [12, 41, 3.5], "Potato, boiled": [1.9, 19, 0.1], "Sweet potato": [1.6, 20, 0.1], "Banana": [1.1, 22, 0.3],
  "Apple": [0.3, 13, 0.2], "Orange": [0.9, 11.5, 0.1], "Berries": [0.8, 11, 0.4], "Milk, semi-skimmed": [3.5, 4.8, 1.8], "Milk, whole": [3.2, 4.8, 3.3], "Yoghurt, plain": [3.5, 4.7, 3.3], "Yoghurt, Greek": [9, 3.9, 5], "Cheese, cheddar": [24, 2, 33], "Egg": [12.6, 0.7, 9.7],
  "Chicken breast": [31, 0, 3.6], "Beef mince": [26, 0, 17], "Pork": [27, 0, 14], "Salmon": [20, 0, 13.5], "Tuna, canned": [26, 0, 1], "Tofu": [8, 2, 4.5], "Lentils, cooked": [9, 19, 0.4], "Chickpeas, cooked": [8.9, 26, 2.6], "Beans, cooked": [8.8, 22, 0.6], "Almonds": [21, 20, 50],
  "Peanut butter": [24, 21, 49], "Olive oil": [0, 0, 100], "Butter": [0.9, 0.1, 81], "Sugar": [0, 100, 0], "Honey": [0.3, 76, 0], "Chocolate, dark": [6, 54, 33], "Pancakes": [6.4, 28, 9.7], "Protein powder": [78, 8, 4],
};
/** Every food with numbers: { id, kcal, m: [protein, carbs, fat], names }. */
export const MACRO_LIST = [
  ...Object.entries(FOODS).map(([k, f]) => ({ id: k, kcal: f[1], m: INGREDIENTS[k], names: f[0] })),
  ...Object.entries(DISHES).map(([k, f]) => ({ id: "dish " + k, kcal: f[1], m: WHOLE[k], names: f[0] })),
  ...Object.entries(DEFAULT_FOODS).map(([k, v]) => ({ id: "table " + k, kcal: v, m: TABLE[k], names: [k] })),
];
const BY_NAME = new Map();
for (const f of MACRO_LIST) if (f.m) for (const n of f.names) { const k = n.toLowerCase(); if (!BY_NAME.has(k)) BY_NAME.set(k, []); BY_NAME.get(k).push(f); }

const num = (v) => (v != null && v !== "" && Number.isFinite(+v) && +v >= 0 && +v <= 100 ? +v : null);
/** Protein, carbs, fat per 100 g as typed by a person: three numbers, null where nothing was typed; null when none was. */
export function cleanMacros(m) {
  const t = Array.isArray(m) ? [0, 1, 2].map((i) => num(m[i])) : [];
  return t.some((v) => v !== null) ? t.map((v) => (v === null ? null : +v.toFixed(2))) : null;
}
/** What is known of a food by name, per 100 g: the person's own numbers (`own`: name -> [p, c, f]) before the table. A
 *  name with the person's own calories keeps the table's proportions; further than half or double, it is some other food. */
export function macrosFor(name, kcal100, own = {}) {
  const q = String(name || "").trim().toLowerCase(), mine = Object.keys(own).find((k) => k.toLowerCase() === q);
  if (mine) return cleanMacros(own[mine]);
  const fits = BY_NAME.get(q), d = kcal100 == null || kcal100 === "" ? null : +kcal100; if (!fits) return null;
  if (d === null) return fits[0].m;
  const near = fits.reduce((a, b) => (Math.abs(b.kcal - d) < Math.abs(a.kcal - d) ? b : a)), s = near.kcal ? d / near.kcal : 1;
  return s < 0.5 || s > 2 ? null : near.m.map((v) => v * s);
}
/** One logged item: { p, c, f } in grams, or null when nothing is known. Numbers logged with the item (`m100`) come
 *  first. `whole` is false when one of the three is missing. */
export function itemMacros(it, own) {
  if (!(+it?.grams > 0)) return null;
  const m = cleanMacros(it.m100) || (itemKcal(it) === null && !Object.keys(own || {}).length ? null : macrosFor(it.name, it.kcal100, own));
  if (!m) return null;
  const [p, c, f] = m.map((v) => ((v ?? 0) * it.grams) / 100);
  return { p, c, f, whole: m.every((v) => v !== null) };
}
/** A day's meals: grams of each, and the kcal (`unknown`) of everything whose protein, carbs and fat are not all known. */
export function dayMacros(meals, own = {}) {
  const out = { p: 0, c: 0, f: 0, unknown: 0 };
  for (const m of meals || []) {
    let seen = 0;
    for (const it of m.items || []) { const x = itemMacros(it, own); if (x) { out.p += x.p; out.c += x.c; out.f += x.f; if (x.whole) seen += itemKcal(it) || 0; } }
    if (Number.isFinite(m.kcal)) out.unknown += Math.max(0, m.kcal - seen);
  }
  if (out.unknown < 5) out.unknown = 0;              // rounding
  return out;
}
