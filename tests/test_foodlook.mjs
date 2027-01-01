// Food in a photo: names and numbers belong together, every name can go on the plate, and the choices follow the rules.
import { readFileSync } from "node:fs";
import { NAMES, DISHES, lookName, shares, judge, judgeSpot, squares, spotSquares } from "../src/foodlook.js";
import { FOODS, MEALS } from "../src/mealbuild.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const words = new Int8Array(readFileSync(new URL("../assets/vendor/food/words.bin", import.meta.url))), food = NAMES.filter((k) => k !== "-"), plate = MEALS.mine.i.map(([k]) => k);
ok(words.length === NAMES.length * 512, "one row of numbers per name"); ok(new Set(food).size === food.length, "no name twice");
for (const k of food) { ok(DISHES[k] ? !FOODS[k] : plate.includes(k), k + " is a dish or an ingredient"); for (const l of ["en", "pt", "de"]) ok(lookName(k, l) && (lookName(k, l) !== k || FOODS[k]), k + " in " + l); }
for (const [k, [n, d, g]] of Object.entries(DISHES)) ok(food.includes(k) && n.length === 3 && d > 0 && d < 900 && g >= 20 && g <= 700, k + " is complete");
const own = (k) => { const i = NAMES.indexOf(k); return shares(Array.from(words.slice(i * 512, i * 512 + 512), (v) => v / Math.hypot(...words.slice(i * 512, i * 512 + 512))), words); };
ok(food.every((k) => { const s = own(k); return Math.abs(s.reduce((a, b) => a + b) - 1) < 1e-9 && NAMES[s.indexOf(Math.max(...s))] === k; }), "each name is most like itself");
const look = (o) => NAMES.map((k) => o[k] || 0), W = look({ salmon: 0.7, corn: 0.1 }), P = [...Array(5).fill(look({ salmon: 0.9, pork: 0.1 })), ...Array(3).fill(look({ corn: 0.9 })), look({ beans: 1 })], j = judge([W, W, ...P]);
ok(j.on.join() === "salmon,corn", "the main food and a side", j.on.join()); ok(j.maybe[0] === "beans" && j.maybe.includes("pork"), "what fills one part is offered first", j.maybe.join());
ok(judge([look({ pancakes: 0.6, crepes: 0.4 }), look({ pancakes: 0.6, crepes: 0.4 }), ...Array(9).fill(look({ pancakes: 0.6, crepes: 0.4 }))]).on.join() === "pancakes", "two words for one food give one");
ok(!judge(Array(11).fill(NAMES.map((k) => (k === "-" ? 1 / 18 : 0)))).on.length, "a table is not food"); ok(judgeSpot([look({ rice: 0.8, mash: 0.1 })]).join() === "rice,mash", "a spot");
for (const [w, h] of [[400, 300], [300, 900]]) ok([...squares(w, h), ...spotSquares(w, h, 0, h)].every(([x, y, c]) => x >= 0 && y >= 0 && x + c <= w + 1e-6 && y + c <= h + 1e-6), "squares stay in the picture");
if (bad) process.exit(1); console.log("foodlook: ok");
