/* Protein, carbohydrate, fat, fibre, sugars, saturated fat and salt of what was eaten. The food log keeps a name, grams and kcal per 100 g; the grams of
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
/* The same foods: [fibre, sugars, saturated fat, salt] in g per 100 g. Sugars are all sugars, those in fruit and milk too. */
const INGREDIENTS2 = {
  bun: [2.3, 6, 1.1, 1.2], bread: [2.7, 5, 0.7, 1.2], wholemeal: [7, 4.3, 0.7, 1.1], tortilla: [3.5, 2.5, 2.5, 1.5], beef: [0, 0, 6.8, 0.9], crispy: [1, 0.5, 2.2, 1.2], chicken: [0, 0, 1, 0.2], veggie: [4.5, 1.5, 1.2, 1.1],
  steak: [0, 0, 4.9, 0.15], pork: [0, 0, 5, 0.15], salmon: [0, 0, 2.7, 0.15], tofu: [1.2, 0.6, 1, 0.03], tuna: [0, 0, 0.3, 0.8], kebab: [0.7, 1, 5.3, 1.6], ham: [0, 1, 1.5, 2.3], bacon: [0, 0, 13.5, 4.5],
  egg: [0, 0.4, 3.1, 0.36], meatballs: [0.8, 1.5, 5.5, 1.3], prawns: [0, 0, 0.2, 0.8], cheese: [0, 0.5, 19, 1.7], mozzarella: [0, 1, 13, 1.2], feta: [0, 4, 14, 2.5], parmesan: [0, 0.8, 17, 3.5], lettuce: [1.3, 0.8, 0, 0.07],
  rocket: [1.6, 2, 0.1, 0.07], spinach: [2.2, 0.4, 0.1, 0.2], tomato: [1.2, 2.6, 0, 0.01], onion: [1.7, 4.2, 0, 0.01], pickles: [1, 1.1, 0, 2], cucumber: [0.5, 1.7, 0, 0.01], mushrooms: [1, 1.5, 0.1, 0.01],
  peppers: [2, 4.2, 0.1, 0.01], olives: [3.3, 0.5, 2, 3.9], corn: [2.7, 4.5, 0.2, 0.5], carrot: [2.8, 4.7, 0, 0.17], broccoli: [2.6, 1.7, 0.1, 0.08], veg: [3.5, 3, 0.1, 0.1], avocado: [6.7, 0.7, 2.1, 0.02],
  pineapple: [1.4, 10, 0, 0], jalapeno: [2.8, 4.1, 0.1, 0.01], ketchup: [0.3, 22, 0, 2.3], mayo: [0, 1.2, 6, 1.3], mustard: [4, 2, 0.2, 2.8], yogsauce: [0.2, 4.5, 1.5, 0.9], bbq: [0.9, 33, 0.1, 2.5],
  butter: [0, 0.1, 51, 0.02], hummus: [6, 1, 2.3, 1], salsa: [1.4, 3.5, 0, 1.5], sour: [0, 3.5, 11.5, 0.1], dressing: [0.3, 6, 4.5, 2], oil: [0, 0, 14, 0], soy: [0.8, 0.5, 0, 14], gravy: [0.3, 0.5, 1.1, 1],
  fries: [3.8, 0.3, 2.3, 0.5], croutons: [4.5, 4, 1.8, 1.8], nuts: [7.5, 4.5, 7, 0.01], seeds: [9, 2, 5.5, 0.02], dough: [2.7, 3, 0.6, 1.3], tomsauce: [1.6, 5, 0.2, 1], salami: [0, 1, 14, 4.2], leaves: [1.6, 0.9, 0, 0.06],
  pasta: [1.8, 0.6, 0.2, 0.01], bolognese: [1.2, 4, 2.4, 0.8], cream: [0.3, 3, 10, 0.9], pesto: [2, 2.5, 6.5, 2.2], rice: [0.4, 0.1, 0.1, 0], quinoa: [2.8, 0.9, 0.2, 0.02], beans: [7, 0.5, 0.1, 0.02],
  edamame: [5, 2.2, 0.6, 0.02], chickpeas: [7.6, 4.8, 0.3, 0.02], lentils: [7.9, 1.8, 0.1, 0.01], potatoes: [1.8, 0.9, 0, 0.01], bready: [4, 4, 0.7, 1.2], oats: [10, 1, 1.2, 0.01], greek: [0, 3.6, 3.2, 0.1],
  milk: [0, 4.8, 1.2, 0.1], granola: [6.5, 22, 4, 0.2], banana: [2.6, 12, 0.1, 0], berries: [3, 7.5, 0, 0], apple: [2.4, 10, 0, 0], honey: [0.2, 76, 0, 0.01], pb: [6, 7, 9.5, 1], choc: [9, 37, 19, 0.03],
  protein: [1.5, 5, 2, 0.8], juice: [0.2, 8.4, 0, 0], mango: [1.6, 13.7, 0.1, 0], broth: [0, 0.3, 0.1, 0.8], noodles: [1.2, 0.5, 0.4, 0.4], creamy: [0, 3.7, 12, 0.1],
};
const WHOLE2 = {
  pizza: [2.3, 3.5, 4.6, 1.4], hamburger: [1.5, 4.5, 4.2, 1], hotdog: [1.2, 4, 5.8, 1.9], sausage: [0.5, 1, 9.3, 2], sandwich: [1.8, 3, 4, 1.3], burrito: [3, 1.5, 3, 1], tacos: [2.5, 2, 4, 1], nachos: [3.5, 2, 6, 1.3],
  quesadilla: [1.8, 2, 7.5, 1.4], falafel: [7, 2, 2.3, 1], lasagna: [1.2, 3, 3, 0.8], mac: [1, 2.5, 4, 0.8], carbonara: [1.2, 0.8, 3.3, 0.9], gnocchi: [1.8, 0.6, 0.3, 1], ravioli: [1.6, 1.5, 2.5, 0.9],
  risotto: [0.6, 0.6, 2.2, 0.8], paella: [1.1, 1, 1, 0.8], friedrice: [1, 0.9, 0.9, 1], curry: [1.6, 2.5, 2.8, 0.8], ramen: [0.6, 0.6, 0.9, 0.9], pho: [0.4, 0.5, 0.4, 0.8], padthai: [1.2, 5, 0.9, 1.1],
  sushi: [0.9, 4, 0.5, 0.9], sashimi: [0, 0, 1.2, 0.15], poke: [1.5, 2, 0.7, 0.9], dumplings: [1.5, 1.5, 2.3, 1.1], springrolls: [2, 2, 2, 1.1], bibimbap: [1.3, 1.8, 1, 0.8], soup: [1.5, 2.5, 0.2, 0.7],
  creamsoup: [0.9, 2.5, 2.7, 0.8], miso: [0.6, 1, 0.2, 1.6], chili: [2.8, 2, 1.9, 0.8], stew: [1.3, 1.5, 1.9, 0.7], fishfillet: [0, 0, 0.5, 0.25], friedfish: [1.9, 0.5, 1.6, 0.7], calamari: [0.5, 0.3, 1.3, 0.8],
  mussels: [0, 0, 0.6, 0.9], cod: [1.1, 0.7, 1.1, 1.2], schnitzel: [0.7, 0.6, 2.6, 1], roast: [0, 0, 3.8, 0.4], ribs: [0, 1.5, 7.7, 0.9], wings: [0.1, 0.4, 4.9, 1], roastchicken: [0, 0, 3.4, 0.5], mash: [1.4, 1.3, 2.3, 0.6],
  bakedpot: [2.2, 1.2, 0, 0.02], wedges: [2.3, 1, 0.7, 0.5], onionrings: [2.2, 4.5, 2.4, 1.2], caesar: [1.1, 1.5, 2.6, 1], greeksalad: [1.2, 3.2, 3.3, 1], caprese: [0.5, 2, 6, 0.6], potsalad: [1.3, 2, 1.1, 0.9],
  coleslaw: [1.7, 7, 1.1, 0.6], omelette: [0, 0.5, 3.7, 0.8], benedict: [0.6, 1, 6.5, 1.3], scrambled: [0, 1.2, 4, 0.8], pancakes: [1, 6, 2.5, 1], waffles: [1.3, 5, 3, 1.2], frenchtoast: [1.1, 8, 3.3, 0.9],
  crepes: [1, 6, 4.2, 0.8], croissant: [2.5, 8, 12, 1.1], garlicbread: [2.3, 2.5, 7.5, 1.4], pretzel: [2.4, 2.5, 0.8, 2.7], cake: [1, 33, 6, 0.6], cheesecake: [0.5, 20, 12, 0.6], pie: [1.4, 16, 3.8, 0.5],
  brownie: [2.3, 37, 7.5, 0.6], cookies: [2, 30, 10, 0.8], doughnut: [1.5, 20, 10, 0.9], muffin: [1.3, 27, 4, 0.9], icecream: [0.5, 21, 6.5, 0.2], custard: [0, 21, 8.5, 0.15], mousse: [1.5, 23, 11.5, 0.15],
  churros: [1.7, 15, 4.5, 0.8], pudding: [0, 18, 9.3, 0.1], nata: [0.8, 18, 7, 0.4], whipped: [0, 8, 18.5, 0.06], strawberries: [2, 4.9, 0, 0], grapes: [0.9, 15.5, 0, 0], orange: [2.4, 9.4, 0, 0], melon: [0.9, 7.5, 0, 0.04],
  fruitsalad: [1.7, 11, 0, 0], beer: [0, 0.3, 0, 0.01], wine: [0, 0.6, 0, 0.01], cola: [0, 10.6, 0, 0.01], latte: [0, 4.5, 1, 0.1], beets: [2.3, 7.5, 0.4, 0.5], asparagus: [2.1, 1.9, 0, 0.01], greenbeans: [3.2, 2.5, 0, 0.01],
  peas: [5.5, 5, 0.1, 0.01], cauli: [2.3, 2, 0.1, 0.05], sweetpot: [3.3, 7, 0.3, 0.1], eggplant: [2.5, 4, 0.6, 0.4], cheeseboard: [0, 0.5, 19, 1.9], chips: [4.4, 0.6, 3.2, 1.3], popcorn: [12, 0.9, 1.6, 1.5],
};
const TABLE2 = {
  Oats: [10, 1, 1.2, 0.01], "Rice, cooked": [0.4, 0.1, 0.1, 0], "Pasta, cooked": [1.8, 0.6, 0.2, 0.01], "Bread, white": [2.7, 5, 0.7, 1.2], "Bread, wholemeal": [7, 4.3, 0.7, 1.1], "Potato, boiled": [1.8, 0.9, 0, 0.01],
  "Sweet potato": [3, 4.2, 0, 0.1], Banana: [2.6, 12, 0.1, 0], Apple: [2.4, 10, 0, 0], Orange: [2.4, 9.4, 0, 0], Berries: [3, 7.5, 0, 0], "Milk, semi-skimmed": [0, 4.8, 1.2, 0.1], "Milk, whole": [0, 4.8, 1.9, 0.1],
  "Yoghurt, plain": [0, 4.7, 2.1, 0.12], "Yoghurt, Greek": [0, 3.6, 3.2, 0.1], "Cheese, cheddar": [0, 0.5, 19, 1.7], Egg: [0, 0.4, 3.1, 0.36], "Chicken breast": [0, 0, 1, 0.2], "Beef mince": [0, 0, 6.8, 0.2],
  Pork: [0, 0, 5, 0.15], Salmon: [0, 0, 2.7, 0.15], "Tuna, canned": [0, 0, 0.3, 0.8], Tofu: [0.5, 0.6, 0.7, 0.02], "Lentils, cooked": [7.9, 1.8, 0.1, 0.01], "Chickpeas, cooked": [7.6, 4.8, 0.3, 0.02],
  "Beans, cooked": [7, 0.5, 0.1, 0.02], Almonds: [12, 4.4, 3.8, 0], "Peanut butter": [6, 7, 9.5, 1], "Olive oil": [0, 0, 14, 0], Butter: [0, 0.1, 51, 0.02], Sugar: [0, 100, 0, 0], Honey: [0.2, 76, 0, 0.01],
  "Chocolate, dark": [9, 37, 19, 0.03], Pancakes: [1, 6, 2.5, 1], "Protein powder": [1.5, 5, 2, 0.8],
};
/** Every food with numbers: { id, kcal, m: [protein, carbs, fat, fibre, sugars, saturated fat, salt], names }. */
const both = (x, y) => (x && y ? [...x, ...y] : null);
export const MACRO_LIST = [
  ...Object.entries(FOODS).map(([k, f]) => ({ id: k, kcal: f[1], m: both(INGREDIENTS[k], INGREDIENTS2[k]), names: f[0] })),
  ...Object.entries(DISHES).map(([k, f]) => ({ id: "dish " + k, kcal: f[1], m: both(WHOLE[k], WHOLE2[k]), names: f[0] })),
  ...Object.entries(DEFAULT_FOODS).map(([k, v]) => ({ id: "table " + k, kcal: v, m: both(TABLE[k], TABLE2[k]), names: [k] })),
];
const BY_NAME = new Map();
for (const f of MACRO_LIST) if (f.m) for (const n of f.names) { const k = n.toLowerCase(); if (!BY_NAME.has(k)) BY_NAME.set(k, []); BY_NAME.get(k).push(f); }

const num = (v) => (v != null && v !== "" && Number.isFinite(+v) && +v >= 0 && +v <= 100 ? +v : null);
/** What is counted, in the order the numbers are kept. Entries from build 424 have the first three only. */
export const NUTRIENTS = ["protein", "carbs", "fat", "fibre", "sugar", "sat", "salt"];
/** Numbers per 100 g as typed by a person, null where nothing was typed; null when none was. */
export function cleanMacros(m) {
  const t = Array.isArray(m) ? NUTRIENTS.map((_, i) => num(m[i])) : [];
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
/** One logged item: grams of each nutrient (null where not known), or null when nothing is known. Numbers logged with
 *  the item (`m100`) come first. */
export function itemNutrients(it, own) {
  if (!(+it?.grams > 0)) return null;
  const m = cleanMacros(it.m100) || (itemKcal(it) === null && !Object.keys(own || {}).length ? null : macrosFor(it.name, it.kcal100, own));
  return m && m.map((v) => (v === null ? null : (v * it.grams) / 100));
}
/** A day's meals: `g`, grams of each nutrient; `part`, whether some food is missing from it; and the kcal (`unknown`) of
 *  everything whose protein, carbs and fat are not all known. */
export function dayMacros(meals, own = {}) {
  const g = NUTRIENTS.map(() => 0), part = NUTRIENTS.map(() => false); let unknown = 0;
  for (const m of meals || []) {
    let seen = 0;
    for (const it of m.items || []) {
      const x = itemNutrients(it, own);
      NUTRIENTS.forEach((_, i) => { if (x?.[i] == null) part[i] = true; else g[i] += x[i]; });
      if (x && x.slice(0, 3).every((v) => v !== null)) seen += itemKcal(it) || 0;
    }
    if (!(m.items || []).length) part.fill(true);
    if (Number.isFinite(m.kcal)) unknown += Math.max(0, m.kcal - seen);
  }
  return { g, part, unknown: unknown < 5 ? 0 : unknown };      // under 5 is rounding
}
