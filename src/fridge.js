/**
 * fridge.js -- what a person has at home and what to buy. Pure: lists in, lists out; no page, no storage.
 *
 * Kept on the profile: `fridge` = [item], `shopping` = [item with `got`], `shopAt` = the shop last chosen.
 * An item: { id, name, shop, g (grams, or ml for a liquid: counted alike), pack, ml?, key?, kcal100?, m100? }.
 *   key   a food of mealbuild.js. `cook` in GROCERY says how many grams on the plate one gram from the shop gives
 *         (dry rice takes up water, meat loses it), because the plate weighs food as it is eaten.
 *   else  a product as sold, with its own numbers per 100 g; `pic` is the food it looks like, for the picture and the portion.
 *
 * GROCERY is a list of usual foods with a usual pack, NOT the range of a shop. Real products come from Open Food Facts
 * (productsURL / readProducts), only when the person searches: people enter that database by hand, so it has gaps and errors.
 */
export const SHOPS = [["billa", "Billa"], ["hofer", "Hofer"], ["other", null]];
export const shopName = (id) => SHOPS.find(([k]) => k === id)?.[1] || null;
export const ITEMS_MAX = 150;
const N = (en, pt, de) => [en, pt, de];
/* group: [key, pack, cook, names as bought (else the plate's), ml] */
export const GROCERY = {
  veg: [["tomato", 500], ["cucumber", 400], ["lettuce", 300], ["leaves", 150], ["spinach", 250], ["rocket", 125], ["carrot", 1000], ["peppers", 500], ["onion", 1000], ["mushrooms", 250], ["broccoli", 500, 1], ["veg", 750, 1, N("Frozen vegetables", "Legumes congelados", "Tiefkühlgemüse")], ["corn", 285, 1, N("Sweetcorn, tin", "Milho, lata", "Mais, Dose")], ["avocado", 160], ["olives", 170], ["pickles", 360]],
  fruit: [["banana", 1000], ["apple", 1000], ["berries", 250], ["mango", 350], ["pineapple", 560, 1, N("Pineapple, tin", "Ananás, lata", "Ananas, Dose")]],
  protein: [["chicken", 500, 0.75, N("Chicken breast, raw", "Peito de frango, cru", "Hühnerbrust, roh")], ["steak", 400, 0.75, N("Beef, raw", "Carne de vaca, crua", "Rindfleisch, roh")], ["pork", 500, 0.75, N("Pork, raw", "Porco, cru", "Schweinefleisch, roh")], ["salmon", 250, 0.85, N("Salmon, raw", "Salmão, cru", "Lachs, roh")], ["tuna", 150, 1, N("Tuna, tin", "Atum, lata", "Thunfisch, Dose")], ["prawns", 250, 0.85], ["egg", 550, 1, N("Eggs, 10", "Ovos, 10", "Eier, 10 Stück")], ["tofu", 200], ["ham", 150], ["bacon", 150, 0.4, N("Bacon, raw", "Bacon, cru", "Speck, roh")], ["salami", 100], ["beans", 255, 1, N("Beans, tin", "Feijão, lata", "Bohnen, Dose")], ["chickpeas", 255, 1, N("Chickpeas, tin", "Grão-de-bico, lata", "Kichererbsen, Dose")], ["lentils", 500, 2.5, N("Lentils, dry", "Lentilhas, secas", "Linsen, trocken")], ["protein", 750]],
  dairy: [["milk", 1000, 1, null, true], ["greek", 500], ["cheese", 250], ["mozzarella", 125], ["feta", 200], ["parmesan", 150], ["sour", 250], ["creamy", 250, 1, null, true], ["butter", 250]],
  carbs: [["rice", 1000, 2.8, N("Rice, dry", "Arroz, cru", "Reis, trocken")], ["pasta", 500, 2.3, N("Pasta, dry", "Massa, crua", "Nudeln, trocken")], ["potatoes", 2000, 1, N("Potatoes", "Batatas", "Kartoffeln")], ["oats", 500], ["bready", 500, 1, N("Bread", "Pão", "Brot")], ["wholemeal", 500], ["tortilla", 370], ["bun", 300], ["quinoa", 500, 2.8, N("Quinoa, dry", "Quinoa, crua", "Quinoa, trocken")], ["noodles", 250, 2.5, N("Asian noodles, dry", "Massa chinesa, crua", "Asianudeln, trocken")], ["granola", 500], ["fries", 750, 0.7, N("Fries, frozen", "Batatas fritas, congeladas", "Pommes, tiefgekühlt")], ["dough", 400]],
  extras: [["oil", 500, 1, null, true], ["tomsauce", 400], ["pesto", 190], ["ketchup", 500], ["mayo", 250], ["mustard", 200], ["hummus", 200], ["soy", 150, 1, null, true], ["nuts", 200], ["seeds", 200], ["honey", 500], ["pb", 350], ["choc", 100], ["juice", 1000, 1, null, true]],
};
const LANG = { en: 0, pt: 1, de: 2 }, ALL = new Map(Object.values(GROCERY).flat().map((x) => [x[0], x]));
/** A usual food as it is bought: { key, pack, name, ml }. `plateName(key)` names those bought as they are eaten. */
export function grocery(key, lang, plateName) {
  const x = ALL.get(key); return x ? { key, pack: x[1], name: x[3]?.[LANG[lang] ?? 0] || plateName(key), ...(x[4] ? { ml: 1 } : {}) } : null;
}
export const cookOf = (key) => ALL.get(key)?.[2] || 1;
export const canBuy = (key) => ALL.has(key);

const newId = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const amount = (v, d = 100) => { const n = Math.round(+v); return n >= 1 ? Math.min(20000, n) : d; };
/** What may be kept of an item. */
export function cleanItem(x) {
  const name = String(x?.name || "").replace(/\s+/g, " ").trim().slice(0, 80); if (!name) return null;
  const pack = amount(x.pack ?? x.g), k = x.kcal100 == null ? null : +x.kcal100;
  return { id: x.id || newId(), name, shop: SHOPS.some(([s]) => s === x.shop) ? x.shop : "other", g: amount(x.g, pack), pack, ...(x.ml ? { ml: 1 } : {}), ...(ALL.has(x.key) ? { key: x.key } : ALL.has(x.pic) ? { pic: x.pic } : {}),
    ...(k != null && k >= 0 && k <= 900 ? { kcal100: k } : {}), ...(Array.isArray(x.m100) ? { m100: x.m100.slice(0, 7) } : {}) };
}
const same = (a, b) => a.shop === b.shop && (a.key || b.key ? a.key === b.key : a.name.toLowerCase() === b.name.toLowerCase());
/** One more: the same food from the same shop grows, anything else comes first. */
export function put(list, item) {
  const one = cleanItem(item); if (!one) return list || [];
  const i = (list || []).findIndex((x) => !x.got && same(x, one)); if (i < 0) return [one, ...(list || [])].slice(0, ITEMS_MAX);
  return list.map((x, j) => (j === i ? { ...x, g: Math.min(20000, x.g + one.g) } : x));
}
export const drop = (list, id) => (list || []).filter((x) => x.id !== id);
export const setAmount = (list, id, g) => (list || []).map((x) => (x.id === id ? { ...x, g: amount(g, x.g) } : x));
/** Everything ticked on the shopping list goes in the fridge: { fridge, shopping, n }. */
export function unpackBag(fridge, shopping) {
  const got = (shopping || []).filter((x) => x.got);
  return { fridge: got.reduceRight((f, { got: _, id: __, ...x }) => put(f, x), fridge || []), shopping: (shopping || []).filter((x) => !x.got), n: got.length };
}
/** Taken out for a meal: uses = [{ id, g }], g as on the plate. What is empty goes; returns { fridge, out: [names used up] }. */
export function take(fridge, uses) {
  const out = [], by = new Map(); for (const u of uses) by.set(u.id, (by.get(u.id) || 0) + Math.max(0, +u.g || 0));
  return { fridge: (fridge || []).flatMap((x) => { if (!by.has(x.id)) return [x]; const left = Math.round(x.g - by.get(x.id) / (x.key ? cookOf(x.key) : 1)); if (left >= 1) return [{ ...x, g: left }]; out.push(x.name); return []; }), out };
}
/** The best first: with calories and protein, carbs and fat, then the rest; the same product once. */
export function sortProducts(list) {
  const seen = new Set(), full = (x) => (x.kcal100 != null) + !!x.m100;
  return list.filter((x) => { const k = x.name.toLowerCase() + (x.pack || ""); return !seen.has(k) && seen.add(k); }).sort((a, b) => full(b) - full(a)).slice(0, 60);
}
/** What there is of it, as it would weigh on the plate. */
export const onPlate = (x) => Math.round(x.g * (x.key ? cookOf(x.key) : 1));
export const amountText = (g, ml, lang) => (g >= 1000 ? `${(g / 1000).toLocaleString(lang, { maximumFractionDigits: 2 })} ${ml ? "L" : "kg"}` : `${g} ${ml ? "ml" : "g"}`);

/* ---- Open Food Facts (ODbL): products that people have recorded for a shop ---- */
const FIELDS = "code,product_name,product_name_de,brands,quantity,nutriments";
/* Each food as Open Food Facts files it, and the German word for it: the shops are Austrian and so are the names. */
const FILED = {
  tomato: ["tomatoes", "Tomaten"], cucumber: ["cucumbers", "Gurke"], lettuce: ["lettuces", "Salat"], leaves: ["salads", "Blattsalat"], spinach: ["spinachs", "Spinat"], rocket: ["arugula", "Rucola"], carrot: ["carrots", "Karotten"], peppers: ["bell-peppers", "Paprika"], onion: ["onions", "Zwiebel"], mushrooms: ["mushrooms", "Champignons"], broccoli: ["broccoli", "Brokkoli"], veg: ["frozen-vegetables", "Tiefkühlgemüse"], corn: ["sweet-corn", "Mais"], avocado: ["avocados", "Avocado"], olives: ["olives", "Oliven"], pickles: ["pickles", "Essiggurken"],
  banana: ["bananas", "Bananen"], apple: ["apples", "Äpfel"], berries: ["berries", "Beeren"], mango: ["mangoes", "Mango"], pineapple: ["pineapples", "Ananas"],
  chicken: ["chicken-breasts", "Hühnerbrust"], steak: ["beef", "Rindfleisch"], pork: ["pork", "Schweinefleisch"], salmon: ["salmons", "Lachs"], tuna: ["tunas", "Thunfisch"], prawns: ["shrimps", "Garnelen"], egg: ["chicken-eggs", "Eier"], tofu: ["tofu", "Tofu"], ham: ["hams", "Schinken"], bacon: ["bacon", "Speck"], salami: ["salami", "Salami"], beans: ["common-beans", "Bohnen"], chickpeas: ["chickpeas", "Kichererbsen"], lentils: ["lentils", "Linsen"], protein: ["protein-powders", "Proteinpulver"],
  milk: ["milks", "Milch"], greek: ["greek-style-yogurts", "Joghurt griechisch"], cheese: ["cheeses", "Käse"], mozzarella: ["mozzarella", "Mozzarella"], feta: ["feta", "Feta"], parmesan: ["parmigiano-reggiano", "Parmesan"], sour: ["sour-creams", "Sauerrahm"], creamy: ["creams", "Schlagobers"], butter: ["butters", "Butter"],
  rice: ["rices", "Reis"], pasta: ["pastas", "Nudeln"], potatoes: ["potatoes", "Kartoffeln"], oats: ["rolled-oats", "Haferflocken"], bready: ["breads", "Brot"], wholemeal: ["wholemeal-breads", "Vollkornbrot"], tortilla: ["wheat-tortillas", "Wraps"], bun: ["hamburger-buns", "Burger Buns"], quinoa: ["quinoa", "Quinoa"], noodles: ["noodles", "Asia Nudeln"], granola: ["granolas", "Knuspermüsli"], fries: ["frozen-fries", "Pommes"], dough: ["pizza-dough", "Pizzateig"],
  oil: ["olive-oils", "Olivenöl"], tomsauce: ["tomato-sauces", "Tomatensauce"], pesto: ["pestos", "Pesto"], ketchup: ["ketchup", "Ketchup"], mayo: ["mayonnaises", "Mayonnaise"], mustard: ["mustards", "Senf"], hummus: ["hummus", "Hummus"], soy: ["soy-sauces", "Sojasauce"], nuts: ["nuts", "Nüsse"], seeds: ["seeds", "Kerne"], honey: ["honeys", "Honig"], pb: ["peanut-butters", "Erdnussbutter"], choc: ["dark-chocolates", "Zartbitterschokolade"], juice: ["orange-juices", "Orangensaft"],
};
/* A shop's own brands: many of their products are recorded without the shop. */
const OWN_BRANDS = { billa: "clever|ja-naturlich|billa|billa-bio", hofer: "milfina|zuruck-zum-ursprung|hofer" };
export const filedAs = (key) => FILED[key] || null;
/** What to ask for a usual food: everything filed under it for the shop, and by the shop's own brands. Both are asked. */
export const shelfURLs = (key, shop) => [{ stores_tags: shop }, { brands_tags: OWN_BRANDS[shop], countries_tags: "en:austria" }].filter((x) => Object.values(x)[0])
  .map((x) => `https://world.openfoodfacts.org/api/v2/search?${new URLSearchParams({ categories_tags: `en:${FILED[key][0]}`, ...x, page_size: "50", sort_by: "unique_scans_n", fields: FIELDS, app_name: "BioScout" })}`);
/** By word, two ways: the site's own search, and its newer service when that one does not answer. */
export const productsURL = (q, shop) => [
  `https://world.openfoodfacts.org/cgi/search.pl?${new URLSearchParams({ action: "process", json: "1", page_size: "30", search_terms: q, tagtype_0: "stores", tag_contains_0: "contains", tag_0: shop, fields: FIELDS, app_name: "BioScout" })}`,
  `https://search.openfoodfacts.org/search?${new URLSearchParams({ q: `${q.replace(/[":\\()[\]{}*?~^!+\-/&|<>]/g, " ")} stores_tags:"${shop}"`, langs: "de,en", page_size: "30", fields: FIELDS })}`];
/** "6 x 50 g", "1,5 l", "500g" in g or ml: { g, ml } or null. */
export function packSize(text) {
  const m = /(?:(\d+)\s*[x×*]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|dag|g|ml|cl|dl|l)\b/i.exec(String(text || "")); if (!m) return null;
  const u = m[3].toLowerCase(), g = Math.round((+m[1] || 1) * parseFloat(m[2].replace(",", ".")) * { kg: 1000, dag: 10, g: 1, ml: 1, cl: 10, dl: 100, l: 1000 }[u]);
  return g >= 1 && g <= 20000 ? { g, ...(/l$/.test(u) ? { ml: 1 } : {}) } : null;
}
export function readProducts(json, shop) {
  const seen = new Set(), num = (v, top) => (v != null && v !== "" && +v >= 0 && +v <= top ? +(+v).toFixed(2) : null);
  return (json?.products || json?.hits || []).flatMap((p) => {
    const s = (v) => (Array.isArray(v) ? v.join(", ") : String(v || "")).replace(/\s+/g, " ").trim(), n = p.nutriments || {}, name = s(p.product_name_de) || s(p.product_name), brand = s(p.brands).split(",")[0].trim(); if (!name) return [];
    const full = (brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name}, ${brand}` : name).slice(0, 80), size = packSize(s(p.quantity)), id = full.toLowerCase() + (size?.g || ""); if (seen.has(id)) return []; seen.add(id);
    const m = ["proteins", "carbohydrates", "fat", "fiber", "sugars", "saturated-fat", "salt"].map((k) => num(n[`${k}_100g`], 100)), kj = num(n.energy_100g, 3800), k = num(n["energy-kcal_100g"], 900) ?? (kj == null ? null : Math.round(kj / 4.184));
    // Calories far from what protein, carbs and fat add up to are a typing mistake in the database: better none than wrong.
    const sum = m.slice(0, 3).every((v) => v != null) ? 4 * m[0] + 4 * m[1] + 9 * m[2] : null, odd = k != null && sum != null && Math.abs(k - sum) > Math.max(25, 0.35 * Math.max(k, sum));
    return [{ name: full, brand, shop, pack: size?.g || null, ...(size?.ml ? { ml: 1 } : {}), kcal100: odd ? null : k, m100: odd || m.slice(0, 3).some((v) => v == null) ? null : m }];
  });
}
