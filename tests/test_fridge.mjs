// The fridge and the shopping list, what a meal takes out, and reading Open Food Facts.
import { GROCERY, grocery, put, drop, setAmount, unpackBag, take, onPlate, packSize, readProducts, productsURL, cleanItem, amountText, filedAs, shelfURLs, sortProducts } from "../src/fridge.js";
import { FOODS, foodName } from "../src/mealbuild.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
for (const l of ["en", "pt", "de"]) for (const [k] of Object.values(GROCERY).flat()) { const g = grocery(k, l, (x) => foodName(x, l)); ok(FOODS[k] && g.name && g.pack > 0, k); }
const rice = { ...grocery("rice", "en"), shop: "billa" };
let f = put([], rice); ok(f.length === 1 && f[0].g === 1000 && f[0].key === "rice", "rice in"); f = put(f, rice); ok(f.length === 1 && f[0].g === 2000, "same food, same shop grows"); f = put(f, { ...rice, shop: "hofer" }); ok(f.length === 2, "another shop is another item");
const id = f[1].id; f = setAmount(f, id, 1000); ok(f[1].g === 1000 && onPlate(f[1]) === 2800, "dry rice weighs more on the plate");
let t = take(f, [{ id, g: 280 }]); ok(t.fridge[1].g === 900 && !t.out.length, "280 g cooked is 100 g dry"); t = take(f, [{ id, g: 2800 }]); ok(t.fridge.length === 1 && t.out[0] === "Rice, dry", "used up"); ok(drop(f, id).length === 1, "drop");
const b = unpackBag([], [{ ...cleanItem({ name: "Milch", shop: "hofer", g: 1000, ml: 1 }), got: 1 }, cleanItem({ name: "Brot", shop: "billa", g: 500 })]); ok(b.n === 1 && b.fridge[0].name === "Milch" && b.fridge[0].ml && !("got" in b.fridge[0]) && b.shopping.length === 1, "bag", JSON.stringify(b));
ok(packSize("6 x 50 g").g === 300 && packSize("1,5 l").g === 1500 && packSize("1,5 l").ml && packSize("500g").g === 500 && packSize("2 Stück") === null && packSize("25 dag").g === 250, "pack sizes");
const p = readProducts({ products: [{ product_name: "Vollmilch", brands: "Milfina", quantity: "1 L", nutriments: { "energy-kcal_100g": 64, proteins_100g: 3.3, carbohydrates_100g: 4.7, fat_100g: 3.6 } }, { product_name: "Heumilch", nutriments: { "energy-kcal_100g": 260, proteins_100g: 3.3, carbohydrates_100g: 4.7, fat_100g: 3.6 } }, { product_name: "" }] }, "hofer");
ok(p.length === 2 && p[0].name === "Vollmilch, Milfina" && p[0].pack === 1000 && p[0].kcal100 === 64 && p[0].m100[0] === 3.3 && p[0].m100[3] === null && p[1].kcal100 === null && p[1].pack === null, "products", JSON.stringify(p));
ok(readProducts({ hits: [{ product_name: "Topfen", brands: ["Clever"] }] }, "billa")[0].name === "Topfen, Clever" && readProducts(null, "billa").length === 0 && productsURL("a&b", "billa").every((u) => new URL(u).hostname.endsWith("openfoodfacts.org") && u.includes("billa")), "the other service, and the addresses");
ok(amountText(1500, 1, "en") === "1.5 L" && amountText(250, 0, "en") === "250 g" && cleanItem({ name: " " }) === null, "text");
for (const [k] of Object.values(GROCERY).flat()) ok(filedAs(k)?.length === 2 && shelfURLs(k, "billa").length === 2 && shelfURLs(k, "hofer").every((u) => new URL(u).searchParams.get("categories_tags") === "en:" + filedAs(k)[0]), k + " can be looked up");
const s2 = sortProducts([{ name: "A", kcal100: null, m100: null }, { name: "B", kcal100: 60, m100: [1, 2, 3] }, { name: "b", kcal100: 60, m100: [1, 2, 3] }]); ok(s2.length === 2 && s2[0].name === "B", "complete ones first, each once");
const c2 = cleanItem({ name: "Reis, Clever", pic: "rice", shop: "billa", pack: 1000, kcal100: 350 }); ok(c2.pic === "rice" && !c2.key && onPlate(c2) === 1000, "a product keeps its picture and is weighed as sold");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("fridge: ok");
