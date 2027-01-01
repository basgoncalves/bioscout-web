/* Meals put together by tapping: a meal (burger, pizza, bowl ...), its ingredients, and a size. This file holds what
 * there is to choose, the arithmetic and the drawing; index.html holds the window. Weights are of one portion in a
 * medium meal; energy is kcal per 100 g, generic and rounded, like foods.js. Words: [en, pt, de]. */
export const SIZES = { s: 0.65, m: 1, l: 1.4 };
const LANG = { en: 0, pt: 1, de: 2 };
const say = (n, lang) => n[LANG[lang] ?? 0];

/* id: [names, kcal/100 g, colour, how it looks in a stack or on a plate] */
export const FOODS = {
  bun: [["Burger bun", "Pão de hambúrguer", "Burgerbrötchen"], 270, "#d9953f", "bun"],
  bread: [["White bread", "Pão branco", "Weißbrot"], 265, "#e3b677", "bread"], wholemeal: [["Wholemeal bread", "Pão integral", "Vollkornbrot"], 247, "#a9713c", "bread"],
  tortilla: [["Tortilla wrap", "Tortilha", "Tortilla"], 310, "#ead2a0", "bread"],
  beef: [["Beef patty", "Hambúrguer de vaca", "Rindfleisch-Patty"], 254, "#6b3d26", "slab"], crispy: [["Crispy chicken", "Frango panado", "Knuspriges Huhn"], 260, "#c9822f", "slab"],
  chicken: [["Grilled chicken", "Frango grelhado", "Gegrilltes Huhn"], 165, "#d9a56a", "slab"], veggie: [["Veggie patty", "Hambúrguer vegetal", "Veggie-Patty"], 180, "#7d6a35", "slab"],
  steak: [["Beef steak", "Bife de vaca", "Rindersteak"], 220, "#7a4129", "slab"], pork: [["Pork", "Porco", "Schwein"], 242, "#c98a6a", "slab"], salmon: [["Salmon", "Salmão", "Lachs"], 208, "#f08a5d", "slab"],
  tofu: [["Tofu", "Tofu", "Tofu"], 120, "#efe3c2", "cube"], tuna: [["Tuna", "Atum", "Thunfisch"], 116, "#c79a86", "slab"], kebab: [["Kebab meat", "Carne de kebab", "Kebabfleisch"], 215, "#94552f", "slab"], ham: [["Ham", "Fiambre", "Schinken"], 125, "#ee9fa0", "sheet"],
  bacon: [["Bacon", "Bacon", "Speck"], 500, "#b0442f", "wave"], egg: [["Egg", "Ovo", "Ei"], 143, "#fff4d6", "egg"], meatballs: [["Meatballs", "Almôndegas", "Fleischbällchen"], 220, "#7b4a2e", "ball"], prawns: [["Prawns", "Camarão", "Garnelen"], 99, "#f29b7f", "ring"],
  cheese: [["Cheese", "Queijo", "Käse"], 402, "#f7b731", "cheese"], mozzarella: [["Mozzarella", "Mozzarella", "Mozzarella"], 280, "#fbf1d3", "melt"], feta: [["Feta", "Queijo feta", "Feta"], 265, "#ffffff", "cube"], parmesan: [["Parmesan", "Parmesão", "Parmesan"], 400, "#f3dc92", "crumb"],
  lettuce: [["Lettuce", "Alface", "Salat"], 15, "#6fbf4b", "leaf"], rocket: [["Rocket", "Rúcula", "Rucola"], 25, "#4d9a3c", "leaf"], spinach: [["Spinach", "Espinafres", "Spinat"], 23, "#3d8b3d", "leaf"], tomato: [["Tomato", "Tomate", "Tomate"], 18, "#e2483d", "disc"],
  onion: [["Onion", "Cebola", "Zwiebel"], 40, "#d9b3d6", "ring"], pickles: [["Pickles", "Pickles", "Essiggurken"], 12, "#8aa83c", "disc"], cucumber: [["Cucumber", "Pepino", "Gurke"], 15, "#a6d785", "disc"], mushrooms: [["Mushrooms", "Cogumelos", "Pilze"], 22, "#cdb79b", "disc"],
  peppers: [["Peppers", "Pimento", "Paprika"], 26, "#f0a02f", "ring"], olives: [["Olives", "Azeitonas", "Oliven"], 145, "#4b4a5e", "ring"], corn: [["Sweetcorn", "Milho", "Mais"], 90, "#f9d342", "crumb"], carrot: [["Carrot", "Cenoura", "Karotte"], 41, "#f28c38", "disc"],
  broccoli: [["Broccoli", "Brócolos", "Brokkoli"], 35, "#4f9d45", "leaf"], veg: [["Mixed vegetables", "Legumes variados", "Gemischtes Gemüse"], 45, "#78b159", "cube"], avocado: [["Avocado", "Abacate", "Avocado"], 160, "#b7cf6a", "disc"], pineapple: [["Pineapple", "Ananás", "Ananas"], 50, "#f7dc5c", "cube"], jalapeno: [["Jalapeños", "Jalapeños", "Jalapeños"], 29, "#5aa845", "ring"],
  ketchup: [["Ketchup", "Ketchup", "Ketchup"], 110, "#c6281f", "sauce"], mayo: [["Mayonnaise", "Maionese", "Mayonnaise"], 680, "#f8efcf", "sauce"], mustard: [["Mustard", "Mostarda", "Senf"], 66, "#d9a915", "sauce"], yogsauce: [["Yoghurt sauce", "Molho de iogurte", "Joghurtsoße"], 90, "#f5f5ef", "sauce"], bbq: [["Barbecue sauce", "Molho barbecue", "Barbecuesoße"], 170, "#6d2417", "sauce"],
  butter: [["Butter", "Manteiga", "Butter"], 717, "#f7e08b", "sauce"], hummus: [["Hummus", "Húmus", "Hummus"], 240, "#dcc08a", "sauce"], salsa: [["Salsa", "Molho salsa", "Salsa"], 30, "#d5432f", "sauce"], sour: [["Sour cream", "Natas azedas", "Sauerrahm"], 195, "#fbf9f0", "sauce"], dressing: [["Dressing", "Molho para salada", "Dressing"], 350, "#e4c871", "sauce"], oil: [["Olive oil", "Azeite", "Olivenöl"], 884, "#c9b037", "sauce"], soy: [["Soy sauce", "Molho de soja", "Sojasoße"], 55, "#4a2517", "sauce"], gravy: [["Gravy", "Molho de carne", "Bratensoße"], 55, "#80502e", "sauce"],
  fries: [["Fries", "Batatas fritas", "Pommes"], 310, "#f3c14b", "stick"], croutons: [["Croutons", "Croutons", "Croutons"], 410, "#c78e4a", "cube"], nuts: [["Nuts", "Frutos secos", "Nüsse"], 600, "#a56b3a", "crumb"], seeds: [["Seeds", "Sementes", "Samen"], 560, "#8d7550", "crumb"],
  dough: [["Pizza base", "Base de pizza", "Pizzaboden"], 265, "#dca255", "base"], tomsauce: [["Tomato sauce", "Molho de tomate", "Tomatensoße"], 45, "#cf3f2b", "pool"], salami: [["Salami", "Salame", "Salami"], 440, "#b8342b", "disc"],
  leaves: [["Mixed leaves", "Mistura de alfaces", "Blattsalat"], 17, "#69b04a", "base"], pasta: [["Pasta, cooked", "Massa cozida", "Nudeln, gekocht"], 158, "#f0cd76", "base"], bolognese: [["Bolognese sauce", "Molho à bolonhesa", "Bolognesesoße"], 110, "#a93b22", "pool"], cream: [["Cream sauce", "Molho de natas", "Rahmsoße"], 190, "#f6ead0", "pool"], pesto: [["Pesto", "Pesto", "Pesto"], 460, "#5f8f33", "sauce"],
  rice: [["Rice, cooked", "Arroz cozido", "Reis, gekocht"], 130, "#f7f3e8", "base"], quinoa: [["Quinoa, cooked", "Quinoa cozida", "Quinoa, gekocht"], 120, "#dcc392", "base"], beans: [["Beans", "Feijão", "Bohnen"], 132, "#7a3228", "crumb"], edamame: [["Edamame", "Edamame", "Edamame"], 120, "#8cc152", "crumb"], chickpeas: [["Chickpeas", "Grão-de-bico", "Kichererbsen"], 164, "#d8b46a", "crumb"], lentils: [["Lentils", "Lentilhas", "Linsen"], 116, "#9a6a3a", "crumb"],
  potatoes: [["Potatoes, boiled", "Batatas cozidas", "Kartoffeln, gekocht"], 87, "#f1d27a", "cube"], bready: [["Slice of bread", "Fatia de pão", "Scheibe Brot"], 260, "#c98f4e", "toast"],
  oats: [["Oats, dry", "Aveia, seca", "Haferflocken, trocken"], 379, "#d9bd8b", "base"], greek: [["Greek yoghurt", "Iogurte grego", "Griechischer Joghurt"], 97, "#fbfaf5", "base"], milk: [["Milk", "Leite", "Milch"], 50, "#fafafa", "pool"], granola: [["Granola", "Granola", "Granola"], 450, "#b9813f", "crumb"], banana: [["Banana", "Banana", "Banane"], 89, "#f8e08e", "disc"], berries: [["Berries", "Frutos vermelhos", "Beeren"], 50, "#7b3fa0", "ball"], apple: [["Apple", "Maçã", "Apfel"], 52, "#d9534a", "cube"], honey: [["Honey", "Mel", "Honig"], 304, "#e8a317", "sauce"], pb: [["Peanut butter", "Manteiga de amendoim", "Erdnussbutter"], 588, "#b8803e", "sauce"], choc: [["Dark chocolate", "Chocolate negro", "Dunkle Schokolade"], 546, "#4e2a1a", "cube"], protein: [["Protein powder", "Proteína em pó", "Proteinpulver"], 375, "#d8c3a5", "crumb"],
  juice: [["Orange juice", "Sumo de laranja", "Orangensaft"], 45, "#f6a623", "pool"], mango: [["Mango", "Manga", "Mango"], 60, "#fbb034", "cube"],
  broth: [["Broth", "Caldo", "Brühe"], 10, "#d8a24a", "base"], noodles: [["Noodles, cooked", "Massa chinesa cozida", "Asianudeln, gekocht"], 138, "#f3da9a", "stick"], creamy: [["Cream", "Natas", "Sahne"], 195, "#fff6e4", "sauce"],
};
/* What to build: kind of drawing, then [ingredient, grams of one portion in a medium one, how many it starts with]. */
export const MEALS = {
  burger: { n: ["Burger", "Hambúrguer", "Burger"], kind: "stack", i: [["bun", 75, 1], ["beef", 110, 1], ["crispy", 110, 0], ["chicken", 110, 0], ["veggie", 100, 0], ["cheese", 20, 1], ["bacon", 15, 0], ["egg", 50, 0], ["lettuce", 15, 1], ["tomato", 30, 1], ["onion", 15, 0], ["pickles", 15, 0], ["avocado", 30, 0], ["mushrooms", 30, 0], ["jalapeno", 10, 0], ["ketchup", 15, 1], ["mayo", 12, 0], ["mustard", 8, 0], ["bbq", 15, 0], ["fries", 115, 0]] },
  pizza: { n: ["Pizza", "Pizza", "Pizza"], kind: "round", i: [["dough", 220, 1], ["tomsauce", 70, 1], ["mozzarella", 100, 1], ["salami", 40, 0], ["ham", 50, 0], ["chicken", 60, 0], ["tuna", 60, 0], ["prawns", 50, 0], ["mushrooms", 40, 0], ["peppers", 40, 0], ["onion", 25, 0], ["olives", 20, 0], ["corn", 30, 0], ["pineapple", 50, 0], ["jalapeno", 15, 0], ["egg", 50, 0], ["rocket", 15, 0], ["parmesan", 10, 0], ["oil", 8, 0]] },
  sandwich: { n: ["Sandwich", "Sandes", "Sandwich"], kind: "stack", i: [["bread", 80, 1], ["wholemeal", 80, 0], ["ham", 40, 1], ["chicken", 70, 0], ["tuna", 60, 0], ["salami", 25, 0], ["bacon", 15, 0], ["egg", 50, 0], ["cheese", 25, 1], ["mozzarella", 40, 0], ["lettuce", 15, 1], ["tomato", 30, 0], ["cucumber", 25, 0], ["avocado", 40, 0], ["butter", 8, 0], ["mayo", 12, 0], ["mustard", 8, 0], ["hummus", 25, 0]] },
  wrap: { n: ["Wrap / kebab", "Wrap / kebab", "Wrap / Kebab"], kind: "stack", i: [["tortilla", 65, 1], ["chicken", 90, 1], ["kebab", 110, 0], ["steak", 90, 0], ["tofu", 90, 0], ["rice", 70, 0], ["beans", 50, 0], ["cheese", 25, 0], ["feta", 30, 0], ["lettuce", 25, 1], ["tomato", 40, 1], ["onion", 20, 0], ["corn", 30, 0], ["avocado", 40, 0], ["jalapeno", 10, 0], ["yogsauce", 30, 1], ["salsa", 30, 0], ["sour", 25, 0], ["hummus", 30, 0]] },
  salad: { n: ["Salad", "Salada", "Salat"], kind: "round", bowl: "#5b7f95", i: [["leaves", 80, 1], ["tomato", 60, 1], ["cucumber", 50, 1], ["carrot", 40, 0], ["peppers", 40, 0], ["onion", 20, 0], ["corn", 40, 0], ["avocado", 60, 0], ["olives", 20, 0], ["chicken", 100, 0], ["tuna", 80, 0], ["salmon", 90, 0], ["egg", 55, 0], ["tofu", 80, 0], ["chickpeas", 70, 0], ["quinoa", 80, 0], ["feta", 40, 0], ["mozzarella", 50, 0], ["nuts", 15, 0], ["croutons", 15, 0], ["dressing", 20, 0], ["oil", 10, 1]] },
  pasta: { n: ["Pasta", "Massa", "Pasta"], kind: "round", bowl: "#8a4b3c", i: [["pasta", 220, 1], ["tomsauce", 120, 1], ["bolognese", 150, 0], ["cream", 100, 0], ["pesto", 25, 0], ["meatballs", 100, 0], ["chicken", 90, 0], ["bacon", 25, 0], ["prawns", 80, 0], ["salmon", 80, 0], ["tuna", 70, 0], ["mushrooms", 50, 0], ["spinach", 40, 0], ["broccoli", 60, 0], ["mozzarella", 50, 0], ["parmesan", 10, 1], ["oil", 8, 0]] },
  bowl: { n: ["Rice bowl", "Taça de arroz", "Reisbowl"], kind: "round", bowl: "#3f5d73", i: [["rice", 200, 1], ["quinoa", 180, 0], ["noodles", 200, 0], ["chicken", 110, 1], ["steak", 110, 0], ["salmon", 100, 0], ["tuna", 90, 0], ["prawns", 90, 0], ["tofu", 100, 0], ["egg", 55, 0], ["beans", 70, 0], ["edamame", 50, 0], ["avocado", 60, 0], ["cucumber", 40, 1], ["carrot", 40, 0], ["corn", 40, 0], ["broccoli", 70, 0], ["veg", 100, 0], ["soy", 12, 1], ["mayo", 12, 0], ["salsa", 30, 0], ["seeds", 5, 0]] },
  plate: { n: ["Plate with sides", "Prato com acompanhamentos", "Teller mit Beilagen"], kind: "round", bowl: "#e9ecef", i: [["chicken", 140, 1], ["steak", 160, 0], ["pork", 140, 0], ["salmon", 140, 0], ["tofu", 130, 0], ["meatballs", 130, 0], ["egg", 55, 0], ["potatoes", 200, 1], ["rice", 160, 0], ["pasta", 180, 0], ["fries", 150, 0], ["beans", 100, 0], ["veg", 120, 1], ["broccoli", 90, 0], ["leaves", 40, 0], ["tomato", 50, 0], ["bready", 40, 0], ["gravy", 50, 0], ["oil", 8, 0], ["butter", 8, 0]] },
  breakfast: { n: ["Oats / yoghurt bowl", "Taça de aveia / iogurte", "Hafer- / Joghurtbowl"], kind: "round", bowl: "#c27c5b", i: [["oats", 50, 1], ["greek", 170, 0], ["milk", 200, 1], ["granola", 45, 0], ["banana", 100, 1], ["berries", 70, 0], ["apple", 80, 0], ["mango", 70, 0], ["nuts", 15, 0], ["seeds", 10, 0], ["honey", 12, 0], ["pb", 16, 0], ["choc", 10, 0], ["protein", 30, 0]] },
  eggs: { n: ["Eggs", "Ovos", "Eierspeise"], kind: "round", bowl: "#40444d", i: [["egg", 55, 2], ["bacon", 20, 0], ["ham", 40, 0], ["cheese", 25, 0], ["feta", 30, 0], ["mushrooms", 40, 0], ["spinach", 30, 0], ["tomato", 50, 0], ["onion", 20, 0], ["avocado", 50, 0], ["beans", 80, 0], ["bready", 40, 1], ["butter", 8, 0], ["oil", 6, 0]] },
  smoothie: { n: ["Smoothie", "Batido", "Smoothie"], kind: "glass", i: [["milk", 200, 1], ["juice", 200, 0], ["greek", 100, 0], ["banana", 100, 1], ["berries", 80, 1], ["mango", 80, 0], ["apple", 80, 0], ["pineapple", 80, 0], ["spinach", 30, 0], ["avocado", 50, 0], ["oats", 30, 0], ["protein", 30, 0], ["pb", 16, 0], ["honey", 10, 0], ["seeds", 8, 0]] },
  soup: { n: ["Soup", "Sopa", "Suppe"], kind: "round", bowl: "#7a6f9b", i: [["broth", 300, 1], ["veg", 100, 1], ["potatoes", 80, 0], ["carrot", 40, 0], ["lentils", 90, 0], ["beans", 80, 0], ["noodles", 90, 0], ["rice", 70, 0], ["chicken", 70, 0], ["tofu", 70, 0], ["egg", 50, 0], ["creamy", 30, 0], ["croutons", 15, 0], ["bready", 40, 0], ["oil", 6, 0]] },
};
/* An empty plate to fill from every food, in these groups. A food weighs here what it weighs in the first meal that
 * has it, unless said otherwise. */
export const GROUPS = {
  protein: ["chicken", "steak", "pork", "beef", "salmon", "tuna", "prawns", "egg", "tofu", "meatballs", "crispy", "veggie", "kebab", "ham", "bacon", "salami", "beans", "lentils", "chickpeas", "edamame", "protein"],
  carbs: ["rice", "potatoes", "pasta", "fries", "quinoa", "noodles", "bready", "wholemeal", "bread", "tortilla", "bun", "oats", "granola", "croutons", "dough"],
  veg: ["veg", "broccoli", "leaves", "tomato", "cucumber", "carrot", "peppers", "corn", "mushrooms", "spinach", "lettuce", "rocket", "onion", "avocado", "olives", "pickles", "jalapeno", "banana", "apple", "berries", "mango", "pineapple"],
  dairy: ["cheese", "mozzarella", "feta", "parmesan", "greek", "milk", "sour", "creamy"],
  extras: ["oil", "butter", "gravy", "tomsauce", "bolognese", "cream", "pesto", "ketchup", "mayo", "mustard", "bbq", "yogsauce", "salsa", "hummus", "dressing", "soy", "nuts", "seeds", "honey", "pb", "choc", "juice", "broth"],
};
const PLATE_G = { corn: 80, bacon: 30, mushrooms: 60, chicken: 140, steak: 160, pork: 140, salmon: 140, tuna: 100, prawns: 100, tofu: 130, ham: 40, beans: 100, lentils: 120, rice: 160, pasta: 180, quinoa: 150, noodles: 180, bread: 40, wholemeal: 40, oats: 50, dough: 110, broccoli: 90, leaves: 40, tomato: 60, cucumber: 50, carrot: 60, avocado: 60, mozzarella: 50, tomsauce: 80, bolognese: 120, cream: 60 };
MEALS.mine = { n: ["New plate", "Novo prato", "Neuer Teller"], kind: "plate", bowl: "#e9ecef", own: true,
  i: Object.values(GROUPS).flat().map((k) => [k, PLATE_G[k] || Object.values(MEALS).flatMap((m) => m.i).find(([q]) => q === k)[1], 0]) };
/** The meals to choose from; the empty plate is offered under the person's own meals. */
export const MENU = Object.keys(MEALS).filter((k) => !MEALS[k].own);

/** What is kept of a meal of one's own, on the profile: only what it holds. */
export const packMeal = (b, name, mid) => ({ mid: mid || Date.now().toString(36), name: String(name).trim().slice(0, 60), meal: b.id, size: b.size, n: Object.fromEntries(Object.entries(b.n).filter(([, v]) => v > 0)), g: { ...b.g }, own: b.own.map((o) => ({ ...o })) });
/** Back to a meal that can be changed. Foods or meals this build does not know are left out; null when nothing is left to show. */
export function unpackMeal(s) {
  if (!s || !MEALS[s.meal]) return null;
  const b = newBuild(s.meal);
  for (const k of Object.keys(b.n)) b.n[k] = Math.max(0, Math.min(MAX_EACH, Math.round(+s.n?.[k]) || 0));
  b.size = SIZES[s.size] ? s.size : "m"; for (const [k, g] of Object.entries(s.g || {})) if (b.n[k] > 0 && +g >= 1 && +g <= 5000) b.g[k] = Math.round(+g);
  b.mid = s.mid; b.name = s.name;
  b.own = (Array.isArray(s.own) ? s.own : []).filter((o) => o && o.name && +o.grams > 0).map((o) => ({ name: String(o.name).slice(0, 80), grams: Math.round(+o.grams), kcal100: Number.isFinite(o.kcal100) ? o.kcal100 : null, ...(Array.isArray(o.m100) ? { m100: o.m100.slice(0, 7) } : {}), ...(o.dish ? { dish: String(o.dish) } : {}) }));
  return b;
}
export const mealName = (id, lang) => say(MEALS[id].n, lang);
export const foodName = (id, lang) => say(FOODS[id][0], lang);
export const MAX_EACH = 4;

/** A meal as it starts: medium, with its usual ingredients. `own` holds foods added by name: { name, grams, kcal100 }. */
export const newBuild = (id) => ({ id, size: "m", n: Object.fromEntries(MEALS[id].i.map(([k, , d]) => [k, d])), g: {}, own: [] });
/** Grams of one portion at a size: to 5 g from 20 g up, to 1 g below. */
export function portion(id, food, size) {
  const g = MEALS[id].i.find(([k]) => k === food)[1] * SIZES[size];
  return g >= 20 ? Math.round(g / 5) * 5 : Math.max(1, Math.round(g));
}
/** Grams of a food in the meal: what the person set, or its portions. */
export const gramsOf = (b, k) => (b.n[k] > 0 ? b.g?.[k] ?? portion(b.id, k, b.size) * b.n[k] : 0);
/** Set a food's grams. The number of portions follows, for the drawing; whole portions stay portions, so a size change keeps them round. */
export function setGrams(b, k, grams) {
  const g = Math.max(0, Math.min(5000, Math.round(grams) || 0)), one = portion(b.id, k, b.size);
  b.g = b.g || {}; delete b.g[k];
  b.n[k] = g ? Math.max(1, Math.min(MAX_EACH, Math.round(g / one))) : 0;
  if (g && g !== one * b.n[k]) b.g[k] = g;
}
/** The same meal at another size: grams set by hand grow and shrink with it. */
export function sized(b, size) {
  const f = SIZES[size] / SIZES[b.size];
  return { ...b, size, n: { ...b.n }, g: Object.fromEntries(Object.entries(b.g || {}).map(([k, g]) => [k, Math.max(1, Math.round(g * f))])),
           own: b.own.map((o) => (o.dish ? { ...o, grams: Math.max(1, Math.round(o.grams * f)) } : o)) };      // a dish from a photo too; weights typed by the person stay
}
/** How far one tap moves a number of grams. */
export const stepOf = (g) => (g < 10 ? 1 : g < 50 ? 5 : 10);
/** The meal's items as the food log keeps them. */
export function buildItems(b, lang) {
  return MEALS[b.id].i.filter(([k]) => b.n[k] > 0).map(([k]) => { const g = gramsOf(b, k); return { name: foodName(k, lang), grams: g, qty: g, unit: "g", kcal100: FOODS[k][1] }; })
    .concat(b.own.map((o) => (o.raw && !(o.grams > 0) ? o.raw : { name: o.name, grams: o.grams, qty: o.grams, unit: "g", kcal100: o.kcal100, ...(o.m100 ? { m100: o.m100 } : {}) })));
}

/** A logged meal, back as something to change. `form` ("burger:l") is kept with meals since build 426; an older one opens
 *  as a plate, which has every food. Foods the app does not know, and the person's own, are `own`. */
export function mealToBuild(m) {
  const [id, size] = String(m.form || "").split(":"), b = newBuild(MEALS[id] ? id : "mine");
  for (const k of Object.keys(b.n)) b.n[k] = 0;
  b.size = SIZES[size] ? size : "m";
  for (const it of m.items || []) {
    const q = String(it.name || "").trim().toLowerCase(), g = +it.grams > 0 ? Math.round(+it.grams) : 0;
    const k = g && !it.m100 && MEALS[b.id].i.map(([x]) => x).find((x) => !(b.n[x] > 0) && FOODS[x][0].some((w) => w.toLowerCase() === q) && FOODS[x][1] === it.kcal100);
    if (k) setGrams(b, k, g);
    else b.own.push({ name: it.name, grams: g, kcal100: it.kcal100 ?? null, ...(it.m100 ? { m100: it.m100 } : {}), ...(g ? {} : { raw: it }) });
  }
  return b;
}

/* ---- the drawing ---- */
const INK = "#1d232c", f1 = (v) => v.toFixed(1);
/** Always the same "random" numbers for the same meal, so nothing jumps when an ingredient is added. */
const dice = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const seedOf = (k) => [...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483000, 7) + 1;
const LAYER = { slab: 22, sheet: 7, wave: 8, cheese: 7, melt: 9, leaf: 12, disc: 9, ring: 7, egg: 11, sauce: 6, cube: 12, crumb: 9, stick: 12, ball: 14, base: 16, pool: 6 };
function layer(shape, c, y, h, w) {
  const x = 150 - w / 2, st = `fill="${c}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"`;
  if (shape === "leaf" || shape === "wave") { const n = 9, s = (w + 16) / n; let d = `M${f1(x - 8)} ${f1(y)}`; for (let i = 0; i < n; i++) d += `q${f1(s / 2)} ${i % 2 ? -h * 0.5 : h * 1.3} ${f1(s)} 0`; return `<path d="${d}V${f1(y - h * 0.4)}H${f1(x - 8)}z" transform="translate(0 ${f1(h * 0.4)})" ${st}/>`; }
  if (shape === "cheese" || shape === "melt") return `<path d="M${f1(x - 5)} ${f1(y)}h${f1(w + 10)}l${f1(-w * 0.16)} 4l${f1(-w * 0.1)} 12l${f1(-w * 0.12)} -12h${f1(-w * 0.2)}l${f1(-w * 0.09)} 9l${f1(-w * 0.1)} -9z" ${st}/>`;
  if (shape === "disc" || shape === "ring") { const n = 3, s = (w - 8) / n; return Array.from({ length: n }, (_, i) => `<rect x="${f1(x + 4 + i * s + 2)}" y="${f1(y)}" width="${f1(s - 4)}" height="${h - 1}" rx="${(h - 1) / 2}" ${st}/>`).join(""); }
  if (shape === "crumb" || shape === "cube" || shape === "ball" || shape === "stick") { const n = 11, s = (w - 10) / n; return Array.from({ length: n }, (_, i) => `<rect x="${f1(x + 5 + i * s)}" y="${f1(y + (i % 3) * 1.5)}" width="${f1(s - 1.5)}" height="${f1(h - 4)}" rx="${shape === "ball" || shape === "crumb" ? 6 : 2}" ${st}/>`).join(""); }
  if (shape === "egg") return `<path d="M${f1(x)} ${f1(y + h)}q${f1(w * 0.1)} ${-h} ${f1(w * 0.5)} ${-h}t${f1(w * 0.5)} ${h}z" ${st}/><ellipse cx="150" cy="${f1(y + h * 0.45)}" rx="22" ry="${f1(h * 0.6)}" fill="#f7a823" stroke="${INK}" stroke-width="1.6"/>`;
  return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h - 1)}" rx="${f1(Math.min(9, h / 2))}" ${st}/>${shape === "slab" ? `<path d="M${f1(x + 16)} ${f1(y + h * 0.4)}h12m22 5h14m28 -6h12m18 6h10" stroke="#00000040" stroke-width="3" stroke-linecap="round"/>` : ""}`;
}
function stack(b) {
  const list = MEALS[b.id].i.filter(([k]) => b.n[k] > 0), shape = (k) => FOODS[k][3], W = 176;
  const wraps = list.filter(([k]) => ["bun", "bread"].includes(shape(k))).map(([k]) => k), fries = b.n.fries > 0 && b.id === "burger";
  // Bottom to top: sauce, meat, cheese and the like, then salad, as it is usually built.
  const rank = { sauce: 0, slab: 1, sheet: 1, egg: 2, base: 1, cube: 2, crumb: 2, cheese: 3, melt: 3, wave: 4, disc: 5, ring: 6, leaf: 7, ball: 2, stick: 2, pool: 0 };
  const fill = []; for (const [k] of [...list].filter(([k]) => !wraps.includes(k) && !(fries && k === "fries")).sort((p, q) => rank[shape(p[0])] - rank[shape(q[0])])) for (let i = 0; i < b.n[k]; i++) fill.push(k);
  for (const o of b.own) fill.push(o);
  const hOf = (k) => (typeof k === "string" ? LAYER[shape(k)] || 9 : 9), wrap = wraps[0], bun = wrap && shape(wrap) === "bun", topH = !wrap ? 0 : bun ? 46 : 15, botH = !wrap ? 0 : bun ? 20 : 15;
  const total = topH + botH + fill.reduce((a, k) => a + hOf(k), 0), col = wrap && FOODS[wrap][2];
  let y = topH, g = "";
  const st = `fill="${col}" stroke="${INK}" stroke-width="1.8"`;
  if (wrap) g += bun ? `<path d="M56 46Q54 4 150 3T244 46Q244 48 240 48H60Q56 48 56 46z" ${st}/>${[[96, 24], [120, 14], [148, 20], [176, 12], [202, 24], [130, 32], [170, 32]].map(([a, c]) => `<ellipse cx="${a}" cy="${c}" rx="4" ry="2.4" fill="#fbe7b8"/>`).join("")}` : `<rect x="58" y="0" width="184" height="16" rx="7" ${st}/>`;
  for (const k of [...fill].reverse()) { const h = hOf(k); g += typeof k === "string" ? layer(shape(k), FOODS[k][2], y, h, W) : layer("base", "#a7b0bd", y, h, W); y += h; }
  if (wrap) g += bun ? `<path d="M58 ${y}H242V${y + 6}Q242 ${y + 19} 226 ${y + 19}H74Q58 ${y + 19} 58 ${y + 6}z" ${st}/>` : `<rect x="58" y="${y}" width="184" height="15" rx="7" ${st}/>`;
  if (!total) return "";
  const s = Math.min(1.25, 168 / total), side = fries ? Array.from({ length: 5 + 2 * b.n.fries }, (_, i) => `<rect x="${f1(251 + (i % 6) * 6)}" y="${f1(118 + ((i * 7) % 11))}" width="5" height="50" rx="1.5" fill="${FOODS.fries[2]}" stroke="${INK}" stroke-width="1"/>`).join("") + `<path d="M248 142h42l-5 44h-32z" fill="#d6403a" stroke="${INK}" stroke-width="1.6"/>` : "";
  return `<g transform="translate(${f1(150 - 150 * s - (fries ? 22 : 0))} ${f1(186 - total * s)}) scale(${f1(s * 10) / 10})">${g}</g>${side}`;
}
function bit(shape, c, x, y, a, own) {
  const st = `fill="${c}" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"`, at = `transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(a)})"`;
  if (own) return `<circle ${at} r="8" ${st}/>`;
  if (shape === "slab") return `<g ${at}><rect x="-17" y="-8" width="34" height="16" rx="7" ${st}/><path d="M-9 -4v8M0 -4v8M9 -4v8" stroke="#00000045" stroke-width="2.4" stroke-linecap="round"/></g>`;
  if (shape === "sheet" || shape === "wave") return `<path ${at} d="M-16 -5q5 -6 11 0t11 0t9 0v9q-5 5 -10 0t-11 0t-10 0z" ${st}/>`;
  if (shape === "leaf") return `<path ${at} d="M-15 0Q-8 -11 0 -7Q9 -12 15 0Q8 10 0 6Q-8 11 -15 0zM-10 0H10" ${st}/>`;
  if (shape === "disc") return `<g ${at}><circle r="10" ${st}/><circle r="5.5" fill="#ffffff40"/></g>`;
  if (shape === "ring") return `<circle ${at} r="8" fill="none" stroke="${INK}" stroke-width="6.4"/><circle ${at} r="8" fill="none" stroke="${c}" stroke-width="4"/>`;
  if (shape === "egg") return `<g ${at}><path d="M-19 0Q-17 -15 -2 -14Q15 -17 19 -2Q18 14 2 14Q-16 17 -19 0z" ${st}/><circle r="7.5" fill="#f7a823" stroke="${INK}" stroke-width="1.2"/></g>`;
  if (shape === "ball") return `<circle ${at} r="8" ${st}/>`;
  if (shape === "crumb") return `<g ${at}>${[[-8, -3], [0, 4], [7, -4], [2, -8], [-4, 9], [11, 5]].map(([p, q]) => `<circle cx="${p}" cy="${q}" r="3.4" fill="${c}" stroke="${INK}" stroke-width=".9"/>`).join("")}</g>`;
  if (shape === "stick") return `<g ${at}>${[-7, 0, 7].map((q) => `<rect x="-17" y="${q - 2.5}" width="34" height="5" rx="2" fill="${c}" stroke="${INK}" stroke-width="1"/>`).join("")}</g>`;
  if (shape === "sauce") return `<path ${at} d="M-20 0q5 -9 10 0t10 0t10 0t10 0" fill="none" stroke="${INK}" stroke-width="6.6" stroke-linecap="round"/><path ${at} d="M-20 0q5 -9 10 0t10 0t10 0t10 0" fill="none" stroke="${c}" stroke-width="4.6" stroke-linecap="round"/>`;
  if (shape === "melt") return `<path ${at} d="M-15 -3Q-8 -13 3 -9Q17 -9 15 2Q12 12 0 9Q-15 13 -15 -3z" fill="${c}" stroke="#00000030" stroke-width="1"/>`;
  if (shape === "toast") return `<g ${at}><path d="M-17 -8Q-20 -18 -9 -18H9Q20 -18 17 -8V13Q17 17 13 17H-13Q-17 17 -17 13z" ${st}/><rect x="-11" y="-12" width="22" height="23" rx="5" fill="#ffffff45"/></g>`;
  return `<g ${at}><rect x="-7.5" y="-7.5" width="15" height="15" rx="3.5" ${st}/></g>`;
}
function round(b) {
  const m = MEALS[b.id], list = m.i.filter(([k]) => b.n[k] > 0), pizza = b.id === "pizza", cx = 150, cy = 96, R = 88;
  let g = pizza ? "" : `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${m.bowl}" stroke="${INK}" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="${R - 9}" fill="#00000022"/>`;
  const inner = pizza ? R - 12 : R - 11, base = list.filter(([k]) => FOODS[k][3] === "base"), pool = list.filter(([k]) => FOODS[k][3] === "pool");
  for (const [k] of base) {
    const c = FOODS[k][2], q = dice(seedOf(k));
    g += `<circle cx="${cx}" cy="${cy}" r="${pizza ? R : inner}" fill="${c}" stroke="${INK}" stroke-width="${pizza ? 2 : 1.2}"/>`;
    if (!pizza && k !== "broth" && k !== "greek") for (let i = 0; i < 46; i++) { const a = q() * 6.283, r = Math.sqrt(q()) * (inner - 7), x = cx + r * Math.cos(a), y = cy + r * Math.sin(a); g += k === "pasta" ? `<path d="M${f1(x - 9)} ${f1(y)}q6 -8 11 0t9 1" fill="none" stroke="#00000028" stroke-width="1.6"/>` : k === "leaves" ? `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="9" ry="4.5" transform="rotate(${f1(q() * 180)} ${f1(x)} ${f1(y)})" fill="${i % 3 ? "#5a9f3f" : "#8cc665"}" stroke="#00000030" stroke-width=".8"/>` : `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="3" ry="1.6" transform="rotate(${f1(q() * 180)} ${f1(x)} ${f1(y)})" fill="#0000001c"/>`; }
  }
  for (const [k] of pool) g += `<path d="M${cx - inner * 0.78} ${cy}Q${cx - inner * 0.8} ${cy - inner * 0.8} ${cx} ${cy - inner * 0.76}T${cx + inner * 0.78} ${cy}Q${cx + inner * 0.72} ${cy + inner * 0.8} ${cx} ${cy + inner * 0.78}T${cx - inner * 0.78} ${cy}z" fill="${FOODS[k][2]}" opacity="${k === "milk" ? 0.85 : 0.95}"/>`;
  if (pizza && !pool.length && base.length) g += "";
  const tops = list.filter(([k]) => !["base", "pool"].includes(FOODS[k][3])).map(([k]) => [k, FOODS[k][3], FOODS[k][2], b.n[k]]).concat(b.own.map((o) => [o.name, "", "#a7b0bd", 1])), order = { melt: 0, leaf: 1, stick: 1, slab: 2, sheet: 2 };
  tops.sort((p, q) => (order[p[1]] ?? 3) - (order[q[1]] ?? 3));
  tops.forEach(([k, shape, c, n], j) => {                            // each ingredient has its own turn of the spiral, so all stay visible
    const q = dice(seedOf(k)), each = shape === "egg" || shape === "toast" ? 1 : shape === "slab" ? 2 : shape === "melt" ? 6 : shape === "cube" && b.id === "plate" ? 9 : 4, count = Math.min(14, each * n);
    for (let i = 0; i < count; i++) { const a = (seedOf(k) % 360) * 0.01745 + i * 2.399 + j * 0.7, r = inner * ((shape === "egg" || shape === "toast") && count === 1 ? 0.45 : 0.2 + 0.62 * Math.sqrt((i + 0.6) / count)); const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a), t = bit(shape, c, x, y, shape === "egg" ? 0 : shape === "toast" ? 15 : q() * 180, !shape); g += shape === "slab" && b.id === "plate" ? `<g transform="translate(${f1(-0.7 * x)} ${f1(-0.7 * y)}) scale(1.7)">${t}</g>` : t; }
  });
  return g;
}
/** A plate from above: every food has its own part of it, larger for more grams. */
function plate(b) {
  const cx = 150, cy = 96, R = 88, r0 = R - 13;
  const parts = MEALS[b.id].i.filter(([k]) => b.n[k] > 0).map(([k]) => ({ k, g: gramsOf(b, k), n: b.n[k], c: FOODS[k][2], s: FOODS[k][3] })).concat(b.own.map((o) => ({ k: o.name, g: o.grams, n: 1, c: "#a7b0bd", s: "" })));
  let g = `<ellipse cx="${cx}" cy="${cy + 3}" rx="${R + 2}" ry="${R + 1}" fill="#00000030"/><circle cx="${cx}" cy="${cy}" r="${R}" fill="#eef0f3" stroke="${INK}" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="${r0}" fill="#dfe3e8"/>`;
  if (!parts.length) return `${g}<path d="M${cx - 14} ${cy}h28M${cx} ${cy - 14}v28" stroke="#8a93a0" stroke-width="5" stroke-linecap="round"/>`;
  const w = parts.map((p) => Math.max(5, Math.sqrt(p.g))), all = w.reduce((a, x) => a + x, 0);
  let a0 = -Math.PI / 2;
  const at = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)], tops = [];
  parts.forEach((p, i) => {
    const span = (w[i] / all) * 2 * Math.PI, a1 = a0 + span, q = dice(seedOf(p.k)), soft = ["base", "pool", "bread", "bun"].includes(p.s);
    if (soft) {
      const [x0, y0] = at(r0 - 4, a0), [x1, y1] = at(r0 - 4, a1);
      g += parts.length === 1 ? `<circle cx="${cx}" cy="${cy}" r="${r0 - 10}" fill="${p.c}" stroke="${INK}" stroke-width="1.4"/>` : `<path d="M${cx} ${cy}L${f1(x0)} ${f1(y0)}A${r0 - 4} ${r0 - 4} 0 ${span > Math.PI ? 1 : 0} 1 ${f1(x1)} ${f1(y1)}z" fill="${p.c}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>`;
      for (let j = 0; j < 9 + span * 9; j++) { const [x, y] = at(14 + Math.sqrt(q()) * (r0 - 26), a0 + span * (0.12 + 0.76 * q())); g += `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="3.4" ry="1.7" transform="rotate(${f1(q() * 180)} ${f1(x)} ${f1(y)})" fill="#0000001f"/>`; }
    } else {
      const big = p.s === "slab" || p.s === "egg" || p.s === "toast" || p.s === "sheet" || p.s === "cheese", count = big ? p.n : Math.min(16, Math.max(2, Math.round((p.s === "sauce" ? 1.5 : 5) * p.n * Math.min(1.6, 0.6 + span / 2))));
      for (let j = 0; j < count; j++) {
        // Pieces side by side in their part: turn by turn across it, from the rim inwards.
        const row = big ? Math.floor(j / 2) : j % 3, a = a0 + span * (big ? (count === 1 ? 0.5 : 0.28 + 0.44 * (j % 2)) : 0.16 + 0.68 * (((j * 0.618) + 0.3) % 1)), r = big ? r0 * (count > 2 ? 0.72 - 0.38 * row : 0.55) : r0 * (0.84 - 0.24 * row);
        const [x, y] = at(r, a), z = p.s === "slab" ? 1.75 : big ? 1.35 : 1, t = bit(p.s === "cheese" ? "melt" : p.s, p.c, 0, 0, p.s === "egg" ? 0 : p.s === "slab" ? (a * 180) / Math.PI + 90 : q() * 180, !p.s);
        tops.push(`<g transform="translate(${f1(x)} ${f1(y)}) scale(${z})">${t}</g>`);
      }
    }
    a0 = a1;
  });
  return g + tops.join("");
}
function glass(b) {
  const list = MEALS[b.id].i.filter(([k]) => b.n[k] > 0), parts = list.map(([k]) => [FOODS[k][2], gramsOf(b, k)]), sum = parts.reduce((a, [, g]) => a + g, 0);
  const mixc = [1, 3, 5].map((at) => (sum ? Math.round(parts.reduce((a, [c, g]) => a + parseInt(c.slice(at, at + 2), 16) * g, 0) / sum) : 0)), h = Math.min(130, sum * 0.3), y = 172 - h, half = 34 + (h / 130) * 11;
  const bits = list.filter(([k]) => !["pool", "sauce", "base"].includes(FOODS[k][3])).slice(0, 6);
  return `${sum ? `<path d="M${f1(150 - half)} ${f1(y)}H${f1(150 + half)}L182 172Q181 178 174 178H126Q119 178 118 172z" fill="rgb(${mixc.join(",")})"/><ellipse cx="150" cy="${f1(y)}" rx="${f1(half)}" ry="7" fill="rgb(${mixc.map((v) => Math.min(255, v + 18)).join(",")})"/>` : ""}
    ${bits.map(([k], i) => `<g opacity=".95">${bit(FOODS[k][3], FOODS[k][2], 40 + (i % 2) * 220 - (i > 1 ? (i % 2 ? 26 : -26) : 0), 60 + Math.floor(i / 2) * 48, i * 25)}</g>`).join("")}
    <path d="M168 6l-14 96" stroke="#e5484d" stroke-width="7" stroke-linecap="round" opacity=".9"/><path d="M102 22L117 172Q118 182 128 182H172Q182 182 183 172L198 22" fill="#ffffff14" stroke="#9aa3af" stroke-width="3" stroke-linejoin="round"/>`;
}
/** The meal as it is now; a small one is drawn smaller. */
export function drawMeal(b) {
  const k = MEALS[b.id].kind, s = { s: 0.78, m: 0.9, l: 1 }[b.size];
  return `<svg viewBox="0 0 300 192" aria-hidden="true"><g transform="translate(${f1(150 - 150 * s)} ${f1((k === "round" || k === "plate" ? 96 : 188) * (1 - s))}) scale(${s})">${k === "stack" ? stack(b) : k === "glass" ? glass(b) : k === "plate" ? plate(b) : round(b)}</g></svg>`;
}
/** One ingredient on its own, for its button. */
export function drawFood(k) {
  const [, , c, s] = FOODS[k];
  if (s === "bun") return `<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M5 22Q5 8 22 8T39 22zM5 27H39Q39 36 32 36H12Q5 36 5 27z" fill="${c}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  if (["bread", "base", "pool"].includes(s)) return `<svg viewBox="0 0 44 44" aria-hidden="true">${s === "bread" ? `<rect x="7" y="8" width="30" height="28" rx="8" fill="${c}" stroke="${INK}" stroke-width="1.6"/>` : `<circle cx="22" cy="22" r="15" fill="${c}" stroke="${INK}" stroke-width="1.6"/>${s === "base" ? `<circle cx="22" cy="22" r="10" fill="#0000001a"/>` : ""}`}</svg>`;
  return `<svg viewBox="0 0 44 44" aria-hidden="true">${s === "cheese" ? `<path d="M6 30L34 12L39 30z" fill="${c}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="29" cy="24" r="3" fill="#00000030"/>` : bit(s, c, 22, 22, 0)}</svg>`;
}
