import { readFileSync } from 'node:fs';

/**
 * Shellfish means prawns, crabs and their family. Mussels and squid are molluscs, which is another allergy.
 * Tree nuts are all nuts but the peanut, and somebody can be allergic to one and not to the other.
 */
export const ALLERGENS = Object.freeze([
  ...['egg', 'fish', 'gluten', 'milk', 'mollusc', 'shellfish', 'soy', 'tree-nuts'],
]);

/**
 * What a food is, whoever sells it. `edible` is our own round guess of what is left after peeling:
 * it decides how much to buy, never the calories. `piece` is one of them, peeled, in grams.
 */
const food = (name, fdcId, more = {}) =>
  Object.freeze({ name, fdcId, unit: 'g', density: 1, edible: 1, piece: null, contains: [], ...more });
const piece = (name, grams) => ({ piece: { name, grams } });
const teaspoon = (grams) => piece('teaspoon', grams);
const drink = (density) => ({ unit: 'ml', density });
/** Fish and meat, so a dish knows whether it is vegetarian. */
const animal = Object.freeze({ animal: true });
/** Things most kitchens have, so a menu does not put a whole jar in the cart for two teaspoons. */
const atHome = Object.freeze({ atHome: true });
/** At home, and on sale too. */
const onSaleToo = Object.freeze({ sold: true });
const nut = Object.freeze({ contains: ['tree-nuts'] });

export const FOODS = Object.freeze({
  banana: food('Banana', 173944, { edible: 0.65, ...piece('banana', 118) }),
  apple: food('Apple', 171688, { edible: 0.9, ...piece('apple', 182) }),
  mango: food('Mango', 169910, { edible: 0.7 }),
  pineapple: food('Pineapple', 169124, { edible: 0.5 }),
  watermelon: food('Watermelon', 167765, { edible: 0.55 }),
  coconut: food('Coconut', 170169, { edible: 0.5 }),
  avocado: food('Avocado', 171706, { edible: 0.7, ...piece('avocado', 136) }),
  orange: food('Orange', 169917, { edible: 0.7, ...piece('orange', 140) }),
  lemon: food('Lemon', 167746, { edible: 0.5, ...piece('lemon', 58) }),
  lime: food('Lime', 168155, { edible: 0.8, ...piece('lime', 67) }),
  kiwi: food('Kiwi fruit', 168153, { edible: 0.75, ...piece('kiwi fruit', 69) }),
  pear: food('Pear', 169118, { edible: 0.9, ...piece('pear', 178) }),
  peach: food('Peach', 169928, { edible: 0.95, ...piece('peach', 150) }),
  carrot: food('Carrot', 170393, { edible: 0.85, ...piece('carrot', 61) }),
  tomato: food('Tomato', 170457, { edible: 0.9, ...piece('tomato', 123) }),
  broccoli: food('Broccoli', 170379, { edible: 0.6 }),
  eggplant: food('Eggplant', 169228, { edible: 0.8 }),
  onion: food('Onion', 170000, { edible: 0.9, ...piece('onion', 110) }),
  kale: food('Kale', 168421, { edible: 0.7 }),
  'sweet-potato': food('Sweet potato', 168482, { edible: 0.7, ...piece('sweet potato', 130) }),
  'sweet-corn': food('Sweet corn', 169998, { edible: 0.35 }),
  mushroom: food('Swiss brown mushroom', 168434, { edible: 0.95, ...piece('mushroom', 18) }),
  potato: food('Red potato', 170029, { edible: 0.75, ...piece('potato', 213) }),
  capsicum: food('Capsicum', 170108, { edible: 0.8, ...piece('capsicum', 119) }),
  cucumber: food('Cucumber', 168409, { edible: 0.95 }),
  pumpkin: food('Red kuri pumpkin', 168475, { edible: 0.7 }),
  garlic: food('Garlic', 169230, { edible: 0.85, ...piece('clove', 3) }),
  lettuce: food('Butter lettuce', 168429, { edible: 0.9 }),
  spinach: food('Baby spinach', 168462, { edible: 0.95 }),
  zucchini: food('Zucchini', 169291, { edible: 0.95, ...piece('zucchini', 196) }),
  cauliflower: food('Cauliflower', 169986, { edible: 0.6 }),
  'green-beans': food('Green beans', 169961, { edible: 0.9 }),
  ginger: food('Ginger', 169231, { edible: 0.9 }),
  strawberry: food('Strawberries', 167762, { edible: 0.95, ...piece('strawberry', 12) }),
  blueberry: food('Blueberries', 171711, { edible: 0.95 }),
  grapes: food('Grapes', 174683, { edible: 0.95 }),
  raspberry: food('Raspberries', 167755, { edible: 0.95 }),
  blackberries: food('Blackberries', 173946, { edible: 0.95 }),
  cherries: food('Cherries', 171719, { edible: 0.9 }),
  salmon: food('Salmon fillet', 175167, { ...animal, contains: ['fish'] }),
  prawns: food('Raw prawns, peeled', 175179, { ...animal, contains: ['shellfish'] }),
  // USDA has no Australian bream. Scup is the closest: the same family of fish.
  bream: food('Sea bream', 175141, { ...animal, edible: 0.5, contains: ['fish'] }),
  cod: food('White fish fillet', 171955, { ...animal, contains: ['fish'] }),
  'tuna-steak': food('Tuna steak', 175159, { ...animal, contains: ['fish'] }),
  trout: food('Rainbow trout', 173717, { ...animal, edible: 0.5, contains: ['fish'] }),
  mussels: food('Mussels', 174216, { ...animal, edible: 0.25, contains: ['mollusc'] }),
  squid: food('Squid', 174223, { ...animal, edible: 0.7, contains: ['mollusc'] }),
  'beef-steak': food('Rib eye steak', 173975, animal),
  'chicken-breast': food('Chicken breast', 171077, animal),
  'whole-chicken': food('Whole chicken', 171447, { ...animal, edible: 0.65 }),
  'chicken-drumsticks': food('Chicken drumsticks', 172373, { ...animal, edible: 0.65 }),
  'pork-chops': food('Pork chops', 168238, { ...animal, edible: 0.8 }),
  bacon: food('Bacon', 168277, animal),
  'lamb-chops': food('Lamb cutlets', 174414, { ...animal, edible: 0.7 }),
  'beef-mince': food('Beef mince', 171796, animal),
  egg: food('Eggs', 171287, { ...piece('egg', 50), whole: true, contains: ['egg'] }),
  milk: food('Full cream milk', 171265, { ...drink(1.03), contains: ['milk'] }),
  butter: food('Salted butter', 173410, { contains: ['milk'] }),
  cheddar: food('Cheddar', 173414, { contains: ['milk'] }),
  mozzarella: food('Mozzarella', 170845, { contains: ['milk'] }),
  feta: food('Feta', 173420, { contains: ['milk'] }),
  cream: food('Thickened cream', 170859, { ...drink(1.01), contains: ['milk'] }),
  yoghurt: food('Plain yoghurt', 171284, { contains: ['milk'] }),
  'brown-rice': food('Brown rice', 169703),
  // USDA has no basmati. Its white rice with long grains is the closest.
  'basmati-rice': food('Basmati rice', 169756),
  quinoa: food('Quinoa', 168874),
  spaghetti: food('Spaghetti', 168927, { contains: ['gluten'] }),
  'red-lentils': food('Red lentils', 174284),
  chickpeas: food('Dried chickpeas', 173756),
  bread: food('Sourdough bread', 172675, { contains: ['gluten'] }),
  oats: food('Rolled oats', 173904, { contains: ['gluten'] }),
  flour: food('Plain flour', 168894, { contains: ['gluten'] }),
  'wholemeal-flour': food('Wholemeal flour', 168893, { contains: ['gluten'] }),
  cinnamon: food('Ground cinnamon', 171320, teaspoon(2.6)),
  turmeric: food('Ground turmeric', 172231, teaspoon(3)),
  paprika: food('Paprika', 171329, teaspoon(2.3)),
  cumin: food('Cumin seeds', 170923, teaspoon(2.1)),
  'black-pepper': food('Black pepper', 170931, teaspoon(2.3)),
  'curry-powder': food('Curry powder', 170924, teaspoon(2)),
  // USDA measured this pepper as a powder. Flakes are only coarser.
  'chilli-flakes': food('Chilli flakes', 170932, teaspoon(1.8)),
  'coriander-seeds': food('Coriander seeds', 170922, teaspoon(1.8)),
  cardamom: food('Cardamom', 170919, teaspoon(2)),
  'olive-oil': food('Olive oil', 171413, { ...atHome, ...teaspoon(4.5) }),
  honey: food('Honey', 169640, { ...atHome, ...onSaleToo, ...teaspoon(7) }),
  'maple-syrup': food('Maple syrup', 169661, teaspoon(6.7)),
  macadamias: food('Macadamias', 170178, nut),
  almonds: food('Almonds', 170567, nut),
  cashews: food('Cashews', 170162, nut),
  // Sold in the shell, so about half of the pack is left. The label is for the nut itself.
  walnuts: food('Walnuts', 170187, { ...nut, edible: 0.45 }),
  pistachios: food('Pistachios', 170184, { ...nut, edible: 0.5 }),
  salt: food('Salt', 173468, { ...atHome, ...teaspoon(6) }),
  'baking-powder': food('Baking powder', 172803, { ...atHome, ...teaspoon(4.6) }),
  'soy-sauce': food('Soy sauce', 174277, { ...atHome, ...teaspoon(5.3), contains: ['gluten', 'soy'] }),
  'coconut-milk': food('Coconut milk, from a can', 170173, atHome),
});
export const SOLD_FOODS = Object.freeze(
  Object.keys(FOODS).filter((key) => !FOODS[key].atHome || FOODS[key].sold),
);

export const NUTRIENTS = Object.freeze([
  'kj',
  'kcal',
  'protein',
  'fat',
  'saturated',
  'carbs',
  'sugars',
  'fibre',
  'sodium',
]);
/** For 100 g of each food. `npm run nutrition` writes this file, so nobody types a number by hand. */
const PER_100_G = Object.freeze(
  JSON.parse(readFileSync(new URL('../data/nutrition.json', import.meta.url), 'utf8')),
);
const isWhole = (nutrient) => ['kj', 'kcal', 'sodium'].includes(nutrient);
const round = (nutrient, value) =>
  isWhole(nutrient) ? Math.round(value) : Math.round((value + Number.EPSILON) * 10) / 10;

/** The label of these foods together. One unknown value makes the sum unknown: a guess of 0 would be a lie. */
export function nutritionOf(parts) {
  const total = (nutrient) => {
    const values = parts.map(({ food: key, amount }) => {
      const value = PER_100_G[key][nutrient];
      return value === null ? null : (value * amount * FOODS[key].density) / 100;
    });
    return values.includes(null)
      ? null
      : round(
          nutrient,
          values.reduce((sum, value) => sum + value, 0),
        );
  };
  return Object.fromEntries(NUTRIENTS.map((nutrient) => [nutrient, total(nutrient)]));
}

/** What the label of a product says, or null when the farmer did not name the food. */
export const labelOf = (key) =>
  key ? { per: `100 ${FOODS[key].unit}`, ...nutritionOf([{ food: key, amount: 100 }]) } : null;
