/* Food in a photo: what can be recognised, and what the numbers mean. The looking itself is food_worker.js; this file is
 * plain data and arithmetic. DISHES are whole dishes that mealbuild.js has no ingredient for: [en, pt, de], kcal per
 * 100 g (generic, rounded), grams of a usual portion. */
import { FOODS, foodName } from "./mealbuild.js";
export const DISHES = {
  pizza: [["Pizza","Pizza","Pizza"], 265, 350],
  hamburger: [["Hamburger","Hambúrguer","Hamburger"], 250, 250],
  hotdog: [["Hot dog","Cachorro-quente","Hotdog"], 260, 150],
  sausage: [["Sausages","Salsichas","Würstchen"], 290, 120],
  sandwich: [["Sandwich","Sandes","Sandwich"], 250, 200],
  burrito: [["Burrito","Burrito","Burrito"], 190, 300],
  tacos: [["Tacos","Tacos","Tacos"], 215, 200],
  nachos: [["Nachos","Nachos","Nachos"], 300, 250],
  quesadilla: [["Quesadilla","Quesadilla","Quesadilla"], 280, 200],
  falafel: [["Falafel","Falafel","Falafel"], 333, 120],
  lasagna: [["Lasagne","Lasanha","Lasagne"], 135, 350],
  mac: [["Macaroni and cheese","Macarrão com queijo","Käsemakkaroni"], 165, 300],
  carbonara: [["Spaghetti carbonara","Esparguete à carbonara","Spaghetti Carbonara"], 190, 300],
  gnocchi: [["Gnocchi","Gnocchi","Gnocchi"], 150, 250],
  ravioli: [["Ravioli","Ravioli","Ravioli"], 170, 250],
  risotto: [["Risotto","Risoto","Risotto"], 140, 300],
  paella: [["Paella","Paelha","Paella"], 150, 350],
  friedrice: [["Fried rice","Arroz frito","Gebratener Reis"], 165, 300],
  curry: [["Curry","Caril","Curry"], 130, 300],
  ramen: [["Ramen","Ramen","Ramen"], 85, 550],
  pho: [["Pho","Pho","Pho"], 60, 600],
  padthai: [["Pad Thai","Pad Thai","Pad Thai"], 165, 350],
  sushi: [["Sushi","Sushi","Sushi"], 150, 200],
  sashimi: [["Raw fish","Peixe cru","Roher Fisch"], 140, 120],
  poke: [["Poke bowl","Poke bowl","Poke Bowl"], 130, 400],
  dumplings: [["Dumplings","Dumplings","Teigtaschen"], 200, 180],
  springrolls: [["Spring rolls","Crepes chineses","Frühlingsrollen"], 230, 150],
  bibimbap: [["Bibimbap","Bibimbap","Bibimbap"], 125, 450],
  soup: [["Vegetable soup","Sopa de legumes","Gemüsesuppe"], 45, 350],
  creamsoup: [["Creamy soup","Sopa cremosa","Cremesuppe"], 85, 350],
  miso: [["Miso soup","Sopa miso","Misosuppe"], 35, 250],
  chili: [["Chili con carne","Chili com carne","Chili con Carne"], 110, 350],
  stew: [["Stew","Guisado","Eintopf"], 110, 350],
  fishfillet: [["Fish fillet","Filete de peixe","Fischfilet"], 110, 150],
  friedfish: [["Fish and chips","Fish and chips","Fish and Chips"], 230, 350],
  calamari: [["Fried calamari","Lulas fritas","Frittierte Calamari"], 175, 150],
  mussels: [["Mussels","Mexilhões","Muscheln"], 110, 150],
  cod: [["Salt cod with potatoes","Bacalhau com batatas","Stockfisch mit Kartoffeln"], 150, 350],
  schnitzel: [["Schnitzel","Panado","Schnitzel"], 250, 180],
  roast: [["Roast meat","Carne assada","Braten"], 200, 150],
  ribs: [["Ribs","Entrecosto","Spareribs"], 290, 250],
  wings: [["Chicken wings","Asas de frango","Chicken Wings"], 270, 200],
  roastchicken: [["Roast chicken","Frango assado","Brathuhn"], 215, 180],
  mash: [["Mashed potato","Puré de batata","Kartoffelpüree"], 105, 180],
  bakedpot: [["Baked potato","Batata assada","Ofenkartoffel"], 95, 200],
  wedges: [["Roast potatoes","Batatas assadas","Bratkartoffeln"], 150, 180],
  onionrings: [["Onion rings","Aros de cebola","Zwiebelringe"], 330, 120],
  caesar: [["Caesar salad","Salada César","Caesar-Salat"], 160, 250],
  greeksalad: [["Greek salad","Salada grega","Griechischer Salat"], 105, 250],
  caprese: [["Caprese salad","Salada caprese","Caprese"], 150, 200],
  potsalad: [["Potato salad","Salada de batata","Kartoffelsalat"], 145, 200],
  coleslaw: [["Coleslaw","Salada de couve","Krautsalat"], 150, 100],
  omelette: [["Omelette","Omelete","Omelett"], 155, 150],
  benedict: [["Eggs Benedict","Ovos Benedict","Eggs Benedict"], 230, 220],
  scrambled: [["Scrambled eggs","Ovos mexidos","Rührei"], 150, 130],
  pancakes: [["Pancakes","Panquecas","Pfannkuchen"], 225, 180],
  waffles: [["Waffles","Waffles","Waffeln"], 290, 150],
  frenchtoast: [["French toast","Rabanadas","Arme Ritter"], 230, 150],
  crepes: [["Crêpes","Crepes","Crêpes"], 225, 150],
  croissant: [["Croissant","Croissant","Croissant"], 406, 60],
  garlicbread: [["Garlic bread","Pão de alho","Knoblauchbrot"], 350, 80],
  pretzel: [["Pretzel","Pretzel","Breze"], 300, 85],
  cake: [["Cake","Bolo","Torte"], 370, 110],
  cheesecake: [["Cheesecake","Cheesecake","Käsekuchen"], 320, 120],
  pie: [["Apple pie","Tarte de maçã","Apfelkuchen"], 240, 130],
  brownie: [["Brownie","Brownie","Brownie"], 430, 70],
  cookies: [["Biscuits","Bolachas","Kekse"], 480, 40],
  doughnut: [["Doughnut","Donut","Donut"], 420, 65],
  muffin: [["Muffin","Queque","Muffin"], 380, 90],
  icecream: [["Ice cream","Gelado","Eis"], 205, 120],
  custard: [["Custard dessert","Leite-creme","Puddingdessert"], 250, 130],
  mousse: [["Chocolate mousse","Mousse de chocolate","Schokoladenmousse"], 300, 110],
  churros: [["Churros","Churros","Churros"], 400, 90],
  pudding: [["Panna cotta","Panna cotta","Panna Cotta"], 220, 130],
  nata: [["Custard tart","Pastel de nata","Pastel de nata"], 300, 60],
  whipped: [["Whipped cream","Chantilly","Schlagsahne"], 300, 30],
  strawberries: [["Strawberries","Morangos","Erdbeeren"], 32, 120],
  grapes: [["Grapes","Uvas","Trauben"], 69, 120],
  orange: [["Orange","Laranja","Orange"], 47, 150],
  melon: [["Melon","Melão","Melone"], 32, 200],
  fruitsalad: [["Fruit salad","Salada de frutas","Obstsalat"], 55, 200],
  beer: [["Beer","Cerveja","Bier"], 43, 500],
  wine: [["Wine","Vinho","Wein"], 83, 150],
  cola: [["Cola","Cola","Cola"], 42, 330],
  latte: [["Milky coffee","Café com leite","Milchkaffee"], 45, 250],
  beets: [["Beetroot salad","Salada de beterraba","Rote-Bete-Salat"], 70, 150],
  asparagus: [["Asparagus","Espargos","Spargel"], 22, 120],
  greenbeans: [["Green beans","Feijão-verde","Grüne Bohnen"], 35, 100],
  peas: [["Peas","Ervilhas","Erbsen"], 80, 80],
  cauli: [["Cauliflower","Couve-flor","Blumenkohl"], 25, 120],
  sweetpot: [["Sweet potato","Batata-doce","Süßkartoffel"], 120, 150],
  eggplant: [["Grilled vegetables","Legumes grelhados","Gegrilltes Gemüse"], 70, 150],
  cheeseboard: [["Cheese board","Tábua de queijos","Käseplatte"], 370, 100],
  chips: [["Crisps","Batatas fritas de pacote","Chips"], 536, 40],
  popcorn: [["Popcorn","Pipocas","Popcorn"], 400, 40],
};
/* One name per row of assets/vendor/food/words.bin; "-" is a thing that is not food (a plate, a fork, a table ...). */
export const NAMES = "bun bread wholemeal tortilla beef crispy chicken steak pork salmon tofu tuna kebab ham bacon egg meatballs prawns cheese mozzarella feta rocket spinach tomato onion pickles cucumber mushrooms peppers olives corn carrot broccoli veg avocado pineapple ketchup mayo hummus salsa sour gravy fries nuts salami leaves pasta bolognese pesto rice quinoa beans edamame chickpeas lentils potatoes bready oats greek milk granola banana berries apple pb choc juice mango noodles pizza hamburger hotdog sausage sandwich burrito tacos nachos quesadilla falafel lasagna mac carbonara gnocchi ravioli risotto paella friedrice curry ramen pho padthai sushi sashimi poke dumplings springrolls bibimbap soup creamsoup miso chili stew fishfillet friedfish calamari mussels cod schnitzel roast ribs wings roastchicken mash bakedpot wedges onionrings caesar greeksalad caprese potsalad coleslaw omelette benedict scrambled pancakes waffles frenchtoast crepes croissant garlicbread pretzel cake cheesecake pie brownie cookies doughnut muffin icecream custard mousse churros pudding nata whipped strawberries grapes orange melon fruitsalad beer wine cola latte beets asparagus greenbeans peas cauli sweetpot eggplant cheeseboard chips popcorn - - - - - - - - - - - - - - - - - -".split(" ");
/* Foods that are easily taken for each other, or that hold one another: only the likeliest of a group is put on the plate. */
const GROUPS = ["ramen pho miso noodles soup creamsoup stew chili padthai curry bolognese","pancakes crepes waffles frenchtoast","omelette scrambled benedict egg","pizza lasagna","ravioli gnocchi pasta risotto carbonara mac lasagna bolognese quinoa","calamari onionrings churros fries friedfish","pudding custard mousse cheesecake cake pie brownie icecream greek whipped sour mayo","burrito tortilla quesadilla tacos","paella friedrice risotto rice bibimbap poke","steak pork chicken roast roastchicken schnitzel crispy ham beef kebab","meatballs falafel","fruitsalad beets peppers","sausage hotdog","garlicbread bread bready wholemeal croissant omelette pretzel","nachos tacos chips","sashimi tuna salmon fishfillet poke","caprese tomato strawberries","bakedpot potatoes mash wedges sweetpot potsalad","leaves caesar rocket greeksalad spinach","hummus pb mayo icecream greek","gravy mousse choc"].map((g) => new Set(g.split(" ")));
const alike = (a, b) => GROUPS.some((g) => g.has(a) && g.has(b));
const LANG = { en: 0, pt: 1, de: 2 };
export const lookName = (k, lang) => (DISHES[k] ? DISHES[k][0][LANG[lang] ?? 0] : FOODS[k] ? foodName(k, lang) : k);

/** Shares per name (they add up to 1) for one look: `e` the picture's 512 numbers, `words` the rows of words.bin. */
export function shares(e, words) {
  const D = e.length, n = words.length / D, s = new Float64Array(n); let top = -Infinity;
  for (let i = 0; i < n; i++) { let dot = 0, len = 0; for (let k = 0; k < D; k++) { const w = words[i * D + k]; dot += w * e[k]; len += w * w; } s[i] = (100 * dot) / Math.sqrt(len); top = Math.max(top, s[i]); }
  let sum = 0; for (let i = 0; i < n; i++) sum += (s[i] = Math.exp(s[i] - top)); return s.map((v) => v / sum);
}
/** From the looks at one photo -- the first two are the whole of it, the rest its parts -- what is on the plate (`on`)
 *  and what might be (`maybe`), likeliest first. Thresholds: measured on 75 photos, see hand-off.md, build 421. */
export function judge(looks, { th = 0.35, floor = 0.15, most = 4, others = 8 } = {}) {
  const parts = looks.slice(2), score = {};
  NAMES.forEach((k, i) => { if (k !== "-") score[k] = Math.max((looks[0][i] + looks[1][i]) / 2, (1.5 * parts.reduce((a, p) => a + p[i], 0)) / (parts.length || 1)); });
  const best = Object.keys(score).sort((a, b) => score[b] - score[a]), on = [];
  for (const k of best) { if (on.length >= most || score[k] < floor || (on.length && score[k] < th)) break; if (!on.some((x) => alike(x, k))) on.push(k); }
  // A food that fills one part of the picture deserves to be offered, however little of the whole it is.
  const near = (k) => Math.max(score[k], 0.5 * Math.max(0, ...parts.map((p) => p[NAMES.indexOf(k)])));
  return { on, maybe: best.filter((k) => !on.includes(k)).map((k) => [k, near(k)]).filter(([, v]) => v > 0.03).sort((a, b) => b[1] - a[1]).slice(0, others).map(([k]) => k) };
}
/** The likeliest names for one spot of the photo. */
export function judgeSpot(looks, n = 4) {
  const t = NAMES.map((k, i) => [k, looks.reduce((a, p) => a + p[i], 0) / looks.length]).filter(([k]) => k !== "-").sort((a, b) => b[1] - a[1]);
  return t.slice(0, n).filter(([, v], i) => !i || v > 0.02).map(([k]) => k);
}
/** Squares to look at, [x, y, side] in picture pixels: the middle, then a 3 x 3 of half-size ones. The whole picture,
 *  padded to a square, is look two: side 0 stands for it. */
export function squares(w, h) {
  const s = Math.min(w, h), c = s / 2, out = [[(w - s) / 2, (h - s) / 2, s], [0, 0, 0]];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) out.push([((w - c) * i) / 2, ((h - c) * j) / 2, c]);
  return out;
}
export function spotSquares(w, h, x, y) {
  return [0.3, 0.45].map((f) => { const c = Math.min(w, h) * f; return [Math.max(0, Math.min(w - c, x - c / 2)), Math.max(0, Math.min(h - c, y - c / 2)), c]; });
}
