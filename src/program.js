/**
 * program.js -- a training and food plan for a day, a week or a month, made from a goal. Pure: settings in, plans out.
 *
 *   settings { span: day|week|month, goal, days: [0..6] (days after the start), kit: none|bar|gym, more: { region: steps up or down },
 *              food: true|false, diet: all|veg }
 *
 * TRAINING. Each goal has sets a week per muscle group, counted as in weeklySets: a set counts for every group its exercise
 * trains. The exercises are chosen one block at a time, always the one that fills most of what is still missing and least of
 * what is already full. Ranges: 12 to 20 sets a week for growth (Baz-Valle 2022), fewer and heavier for strength, strength
 * work on at least two days plus 150 minutes of moderate movement a week for health (WHO 2020). A month repeats the week: one
 * repetition more in weeks 2 and 3, and 60 % of the sets in week 4.
 * FOOD. Menus are everyday meals of mealbuild.js. Two factors, one for the protein foods and one for the rest, are solved so
 * that the day meets its calories and protein; both stay within what still looks like a plate.
 * Everything is a starting point for healthy adults, and everything can be changed by hand.
 */
import { REGION_EXERCISES, regionsFor } from "./bodymap.js";
import { MEALS, FOODS } from "./mealbuild.js";
import { macrosFor } from "./macros.js";

export const SPANS = ["day", "week", "month"];
export const TRAIN_REGIONS = ["shoulders", "chest", "back", "biceps", "triceps", "core", "glutes", "quads", "hamstrings", "calves"];
const all = (big, small, core = small, calves = small) => ({ shoulders: small, chest: big, back: big, biceps: small, triceps: small, core, glutes: big, quads: big, hamstrings: big, calves });
/* food: the nutrition goal of energy.js. move: minutes of walking or running on the other days. */
export const TEMPLATES = {
  muscle: { days: [0, 1, 3, 4], sets: { ...all(14, 12, 8, 8), glutes: 9 }, reps: 10, food: "gain" },
  strength: { days: [0, 2, 4], sets: all(10, 8, 6, 4), reps: 5, food: "maintain" },
  lose: { days: [0, 2, 4], sets: all(9, 6, 6, 4), reps: 12, food: "lose", move: "walk", min: 40 },
  fit: { days: [0, 3], sets: all(6, 4, 4, 2), reps: 12, food: "maintain", move: "walk", min: 30 },
  endurance: { days: [0, 3], sets: all(6, 4, 6, 6), reps: 12, food: "maintain", move: "run", min: 35 },
};
export const GOAL_IDS = Object.keys(TEMPLATES);
const NEEDS = { pullup: "bar", dip: "bar", ohpress: "gym", raise: "gym", row: "gym", deadlift: "gym", curl: "gym" }, KITS = ["none", "bar", "gym"];
const HOLD = ["plank", "sideplank"], LOADED = ["squat", "lunge", "deadlift", "bridge", "ohpress", "row", "pullup", "dip"], OUT = ["neck", "cmj", "sj", "wallsit", "slsquat"];
export const exercisesFor = (kit) => [...new Set(TRAIN_REGIONS.flatMap((r) => REGION_EXERCISES[r]))].filter((a) => !OUT.includes(a) && (!NEEDS[a] || KITS.indexOf(kit) >= KITS.indexOf(NEEDS[a])));
/** What a kind of equipment cannot train: a pull needs something to pull on. */
export const untrained = (kit) => TRAIN_REGIONS.filter((r) => !REGION_EXERCISES[r].some((a) => exercisesFor(kit).includes(a)));
export const BLOCK_MAX = 7, SESSION_MAX = 24;

export function defaults(goal = "fit", span = "week", had = {}) {
  const t = TEMPLATES[goal] || TEMPLATES.fit;
  return { span, goal: TEMPLATES[goal] ? goal : "fit", days: [...t.days], kit: KITS.includes(had.kit) ? had.kit : "none", more: {}, food: had.food !== false, diet: had.diet === "veg" ? "veg" : "all" };
}
export function cleanSettings(s) {
  const d = defaults(s?.goal, SPANS.includes(s?.span) ? s.span : "week", s || {}), days = [...new Set(Array.isArray(s?.days) ? s.days : [])].filter((x) => Number.isInteger(x) && x >= 0 && x < 7).sort();
  for (const r of TRAIN_REGIONS) { const n = Math.round(+s?.more?.[r]); if (n) d.more[r] = Math.max(-15, Math.min(15, n)); }
  return { ...d, days: days.length ? days : d.days };
}
/* Which groups a session is for: everything up to three days a week, upper and lower at four, push, pull and legs beyond; without weights always everything, as there is too little to split. */
const UP = ["shoulders", "chest", "back", "biceps", "triceps", "core"], LOW = ["glutes", "quads", "hamstrings", "calves", "core"], PUSH = ["chest", "shoulders", "triceps", "core"], PULL = ["back", "biceps", "core"];
const split = (n) => (n <= 3 ? Array(n).fill(TRAIN_REGIONS) : n === 4 ? [UP, LOW, UP, LOW] : n === 5 ? [PUSH, PULL, LOW, UP, LOW] : n === 6 ? [PUSH, PULL, LOW, PUSH, PULL, LOW] : [PUSH, PULL, LOW, UP, LOW, UP, LOW]);

/** The sessions of a week: one list of { activity, sets, reps, kg } per training day. `dose(activity)` = the last load used. */
export function weekSessions(s, dose = () => null) {
  const t = TEMPLATES[s.goal], one = s.span === "day", n = one ? 1 : s.days.length, focus = s.kit === "gym" ? split(n) : Array(n).fill(TRAIN_REGIONS), pool = exercisesFor(s.kit), need = Object.fromEntries(TRAIN_REGIONS.map((r) => [r, t.sets[r] * (one ? 0.5 : 1)]));
  const out = focus.map(() => []), total = (x) => x.reduce((a, it) => a + it.sets, 0), used = new Map();
  for (let guard = 0; guard < 120; guard++) {
    let best = null;
    out.forEach((list, d) => {
      const room = Math.min(3, SESSION_MAX - total(list)); if (room < 2) return;
      for (const a of pool) {
        const at = list.find((x) => x.activity === a), block = at ? 1 : Math.min(3, room); if (!at && list.length >= BLOCK_MAX) continue; if (at && at.sets >= 6) continue;
        const R = regionsFor(a).filter((r) => TRAIN_REGIONS.includes(r)), main = R.filter((r) => focus[d].includes(r)); if (!main.length) continue;
        let gain = 0; for (const r of R) { const fill = Math.min(block, Math.max(0, need[r])); gain += fill * (focus[d].includes(r) ? 1 : 0.5) * (1 + Math.max(0, need[r]) / Math.max(4, t.sets[r])) - (block - fill) * (need[r] - block < -0.5 * t.sets[r] - 1 ? 1.2 : 0.15); }
        gain = gain / (at ? 1 : block) * (at ? 0.8 : 1) + (LOADED.includes(a) || a === "pushup" ? 0.25 : 0) - total(list) * 0.03 - (at ? 0 : 0.25 * (used.get(a) || 0)) - (list.some((x) => x.activity !== a && regionsFor(x.activity).join() === regionsFor(a).join()) ? 0.2 : 0);
        if (gain > 0.05 && (!best || gain > best.gain + 1e-9)) best = { gain, d, a, block, at, R };
      }
    });
    if (!best) break;
    if (best.at) best.at.sets += best.block; else { out[best.d].push({ activity: best.a, sets: best.block }); used.set(best.a, (used.get(best.a) || 0) + 1); }
    for (const r of best.R) need[r] -= best.block;
  }
  // Exercises come in blocks, so a group can end short of its goal: single sets make up for it.
  for (const r of TRAIN_REGIONS) for (let i = 0; i < 6 && !untrained(s.kit).includes(r) && setsOf(out)[r] < 0.85 * t.sets[r] * (one ? 0.5 : 1); i++) if (!adjust(out, r, 1, s, dose)) break;
  const order = [...LOADED, ...pool];
  return out.map((list) => list.sort((a, b) => (HOLD.includes(a.activity) - HOLD.includes(b.activity)) || order.indexOf(a.activity) - order.indexOf(b.activity)).map((it) => newItem(it.activity, s.goal, dose, it.sets)));
}
/** More (+1) or less (-1) for one muscle group: a set on the exercise that trains it with the least beside it, a new exercise when
 *  those are full. Changes `sessions`; false when nothing can change. */
export function adjust(sessions, r, by, s, dose = () => null) {
  const total = (x) => x.reduce((a, it) => a + it.sets, 0), side = (a) => regionsFor(a).length + REGION_EXERCISES[r].indexOf(a) * 0.3, has = sessions.flatMap((list) => list.filter((it) => regionsFor(it.activity).includes(r)).map((it) => ({ list, it })));
  if (by < 0) { const x = has.sort((a, b) => side(a.it.activity) - a.it.sets * 0.5 - (side(b.it.activity) - b.it.sets * 0.5))[0]; if (!x) return false; if (--x.it.sets < 1) x.list.splice(x.list.indexOf(x.it), 1); return true; }
  const up = has.filter((x) => x.it.sets < 8 && total(x.list) < SESSION_MAX + 6).map((x) => ({ ...x, c: side(x.it.activity) + total(x.list) * 0.08 + x.it.sets * 0.2 + (x.it.sets >= 5 ? 1.5 : 0) })), fresh = [];
  for (const list of sessions) if (list.length < 10 && total(list) < SESSION_MAX + 6) for (const a of exercisesFor(s.kit)) if (regionsFor(a).includes(r) && !list.some((x) => x.activity === a)) fresh.push({ list, a, c: side(a) + total(list) * 0.08 + 0.9 });
  const best = [...up, ...fresh].sort((a, b) => a.c - b.c)[0]; if (!best) return false;
  if (best.it) best.it.sets++; else best.list.splice(best.list.findIndex((x) => HOLD.includes(x.activity)) < 0 ? best.list.length : best.list.findIndex((x) => HOLD.includes(x.activity)), 0, newItem(best.a, s.goal, dose, 1)); return true;
}
/** How many sets one step is: two a week, one in a single session. */
export const stepOf = (s) => (s.span === "day" ? 1 : 2);
export function newItem(activity, goal, dose = () => null, sets = 3) {
  const last = dose(activity), kg = last?.known && last.kg > 0 ? last.kg : 0, t = TEMPLATES[goal];
  return { activity, sets, reps: HOLD.includes(activity) ? 1 : t.reps < 8 && !(LOADED.includes(activity) && NEEDS[activity] !== "bar" && (kg || NEEDS[activity])) ? 8 : t.reps, kg };
}
/** Sets a week per group, as the sessions have them. */
export function setsOf(sessions) { const o = Object.fromEntries(TRAIN_REGIONS.map((r) => [r, 0])); for (const it of sessions.flat()) for (const r of regionsFor(it.activity)) if (r in o) o[r] += it.sets; return o; }

/** One session in week `w` (0 to 3) of a month. */
export const inWeek = (items, w) => items.map((it) => ({ ...it, sets: w === 3 ? Math.max(1, Math.round(it.sets * 0.6)) : it.sets, reps: HOLD.includes(it.activity) ? it.reps : it.reps + (w === 3 ? 0 : w) }));

/* ---- food ---- */
/* [kind of meal, { food: grams }, vegetarian]. Every food is one of that kind's own (tests/test_program.mjs). */
export const MENU = {
  breakfast: [["breakfast", { oats: 60, milk: 200, banana: 100, nuts: 15 }, 1], ["eggs", { egg: 110, bready: 80, tomato: 80, butter: 6 }, 1], ["breakfast", { greek: 200, granola: 45, berries: 100, honey: 10 }, 1], ["smoothie", { milk: 250, banana: 100, berries: 80, oats: 40, protein: 25 }, 1]],
  lunch: [["bowl", { rice: 200, chicken: 120, cucumber: 60, carrot: 50, avocado: 50, soy: 10 }], ["wrap", { tortilla: 110, beans: 80, cheese: 30, lettuce: 30, tomato: 60, yogsauce: 30 }, 1], ["salad", { leaves: 80, tuna: 110, chickpeas: 100, tomato: 80, corn: 50, oil: 12 }], ["pasta", { pasta: 230, tomsauce: 130, mozzarella: 60, spinach: 50, parmesan: 10 }, 1], ["sandwich", { wholemeal: 120, chicken: 90, tomato: 50, lettuce: 20, avocado: 50 }], ["bowl", { quinoa: 200, tofu: 130, edamame: 60, carrot: 50, broccoli: 80, soy: 12 }, 1]],
  dinner: [["plate", { salmon: 140, potatoes: 250, broccoli: 130, oil: 8 }], ["plate", { tofu: 150, rice: 200, veg: 150, oil: 10 }, 1], ["pasta", { pasta: 220, bolognese: 180, parmesan: 12, mushrooms: 60 }], ["soup", { broth: 300, lentils: 200, carrot: 60, potatoes: 120, bready: 60, oil: 8 }, 1], ["plate", { chicken: 150, rice: 200, veg: 150, oil: 10 }], ["eggs", { egg: 165, feta: 40, spinach: 60, tomato: 80, bready: 80, oil: 6 }, 1], ["plate", { steak: 140, potatoes: 250, leaves: 60, tomato: 60, oil: 10 }]],
  snack: [["breakfast", { greek: 170, berries: 80 }, 1], ["breakfast", { apple: 150, nuts: 25 }, 1], ["smoothie", { milk: 250, banana: 100, pb: 15 }, 1], ["breakfast", { greek: 150, banana: 80, seeds: 10 }, 1]],
};
export const SLOTS = Object.keys(MENU);
const PROTEIN = ["chicken", "tuna", "salmon", "steak", "tofu", "egg", "greek", "protein", "bolognese", "lentils", "edamame", "beans", "feta", "mozzarella", "cheese", "chickpeas"];
const choices = (slot, diet) => MENU[slot].filter((m) => diet !== "veg" || m[2]);
const P100 = (k) => macrosFor(FOODS[k][0][0], FOODS[k][1])?.[0] || 0;
export const mealKcalOf = (m) => Object.entries(m.g).reduce((a, [k, g]) => a + g * FOODS[k][1] / 100, 0);
export const mealProteinOf = (m) => Object.entries(m.g).reduce((a, [k, g]) => a + g * P100(k) / 100, 0);
/** A day's meals: `pick` = which one of each slot. Amounts are fitted to the targets. */
export function dayMenu(pick, diet, aim) {
  const meals = SLOTS.map((s) => { const L = choices(s, diet), i = ((pick[s] || 0) % L.length + L.length) % L.length; return { s, i, m: L[i][0], g: { ...L[i][1] } }; });
  return aim ? fitMenu(meals, aim) : meals;
}
function fitMenu(meals, aim) {
  const sum = (f, on) => meals.reduce((a, m) => a + Object.entries(m.g).reduce((b, [k, g]) => b + (PROTEIN.includes(k) === on ? f(k) * g / 100 : 0), 0), 0), kc = (k) => FOODS[k][1];
  const Kp = sum(kc, true), Ko = sum(kc, false), Pp = sum(P100, true), Po = sum(P100, false), det = Kp * Po - Ko * Pp, hold = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let fp = hold(Math.abs(det) > 1e-6 ? (aim.kcal * Po - Ko * aim.protein) / det : 1, 0.6, 2), fo = hold((aim.kcal - fp * Kp) / Ko, 0.5, 2.2); fp = hold((aim.kcal - fo * Ko) / Kp, 0.6, 2.2);
  const round = (g) => (g >= 20 ? Math.round(g / 5) * 5 : Math.max(1, Math.round(g)));
  return meals.map((m) => ({ ...m, g: Object.fromEntries(Object.entries(m.g).map(([k, g]) => [k, round(g * (PROTEIN.includes(k) ? fp : fo))])) }));
}
/** Different meals through the week: every slot moves on by one a day. */
export const weekPicks = (n = 7) => Array.from({ length: n }, (_, d) => Object.fromEntries(SLOTS.map((s, i) => [s, d + (i === 2 ? 1 : 0)])));
/** Rough energy of a strength session: 3 minutes a set at 4.5 kcal per kg and hour. */
export const sessionKcal = (items, massKg) => Math.round(items.reduce((a, it) => a + it.sets, 0) * 3 / 60 * 4.5 * (massKg || 70));
export const okFoods = (m) => MEALS[m[0]] && Object.keys(m[1]).every((k) => MEALS[m[0]].i.some(([x]) => x === k));
