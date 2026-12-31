import { ALLERGENS, FOODS, nutritionOf } from './foods.js';

export const MEALS = Object.freeze(['breakfast', 'lunch', 'dinner']);
/** In percent of the amounts in the recipe. */
export const PORTIONS = Object.freeze({ small: 75, normal: 100, large: 130 });
export const MAX_PEOPLE = 20;

/** Nobody weighs 183 g of pumpkin. Small amounts keep half grams, because spices are small. */
function stepFor(amount) {
  if (amount < 10) return 0.5;
  return amount < 50 ? 1 : 5;
}

/** Up, never down: a little too much is better than a hungry guest. */
function roundUp(amount, { whole, piece }) {
  const step = whole ? piece.grams : stepFor(amount);
  // Without the small correction 0.3 * 10 would need one step more than 3.
  return Math.ceil(amount / step - 1e-9) * step;
}

/** "About 1.5 onions", in quarters. */
const aboutOf = (amount, piece) =>
  piece && { count: Math.max(1, Math.round((amount / piece.grams) * 4)) / 4, name: piece.name };

/** What stands in the kitchen for this many people. */
export function ingredientsFor(recipe, { people, portion }) {
  return recipe.ingredients.map(([food, forOne]) => {
    const { name, unit, piece, atHome = false } = FOODS[food];
    const amount = roundUp((forOne * people * PORTIONS[portion]) / 100, FOODS[food]);
    return { food, name, amount, unit, about: aboutOf(amount, piece), atHome };
  });
}

/** One serving, from the raw foods. The oil in the pan counts too, whoever sold it. */
export const servingOf = ({ ingredients }, portion = 'normal') =>
  nutritionOf(ingredients.map(([food, forOne]) => ({ food, amount: (forOne * PORTIONS[portion]) / 100 })));

/** Worked out from the foods, so a new ingredient cannot be forgotten in a list. */
export function factsOf({ ingredients }) {
  const foods = ingredients.map(([food]) => FOODS[food]);
  return {
    vegetarian: !foods.some(({ animal }) => animal),
    contains: ALLERGENS.filter((allergen) => foods.some(({ contains }) => contains.includes(allergen))),
  };
}

/** Adds up all dishes first, because two half onions are one onion. @returns {Map<string, any>} */
export function shoppingFor(meals) {
  const needs = new Map();
  for (const { recipe, people, portion } of meals) {
    for (const { food, name, amount, unit, atHome } of ingredientsFor(recipe, { people, portion })) {
      const before = needs.get(food)?.amount ?? 0;
      needs.set(food, { food, name, amount: before + amount, unit, atHome });
    }
  }
  return needs;
}

/** Peel and stones are paid for too, so we buy more than we cook. */
export const toBuy = ({ food, amount }) => Math.ceil(amount / FOODS[food].edible - 1e-9);
export const packsFor = (needed, packAmount) => Math.ceil(needed / packAmount);
