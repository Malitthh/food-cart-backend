import { invalidField, notFound } from '../errors.js';
import { EATING_OUT } from '../data/eating-out.js';
import { RECIPES } from '../data/recipes/index.js';
import { FOODS } from '../rules/foods.js';
import { factsOf, ingredientsFor, packsFor, servingOf, shoppingFor, toBuy } from '../rules/menus.js';
import { maxPerLine } from '../rules/space.js';

const BY_ID = new Map(
  RECIPES.map((recipe) => [
    recipe.id,
    {
      ...recipe,
      ...factsOf(recipe),
      image: recipe.id,
      kcal: servingOf(recipe).kcal,
      eatingOut: EATING_OUT[recipe.eatingOut],
    },
  ]),
);
const ONE_PLATE = Object.freeze({ people: 1, portion: 'normal' });
const sum = (rows, valueOf) => rows.reduce((total, row) => total + valueOf(row), 0);

export const findDish = (id) => BY_ID.get(id);

/** The dishes of a menu. An order may name only dishes that exist. */
export const findMeals = (meals) =>
  meals.map(({ recipeId, people, portion }, index) => {
    const recipe = BY_ID.get(recipeId);
    if (!recipe) throw invalidField(`meals.${index}.recipeId`, 'We do not have this recipe');
    return { recipe, people, portion };
  });

/** The cheapest way to buy enough. A pack that waits in the customer's own warehouse goes first. */
function choose(offers, needed, reader) {
  const options = offers.map((product) => {
    const quantity = packsFor(needed, product.packAmount);
    const here = product.here ?? product.stock;
    return { product, quantity, isHere: here >= quantity, cost: quantity * product.priceCents };
  });
  const [best] = options
    .filter(({ product, quantity }) => Math.min(product.stock, maxPerLine(reader)) >= quantity)
    .sort((a, b) => Number(b.isHere) - Number(a.isHere) || a.cost - b.cost);
  return best;
}

/** From "dinner for four" to packs in the basket. */
export function createMenuService({ products }) {
  const sold = (needs) => needs.filter(({ atHome }) => !atHome);
  const offersFor = (needs, at) =>
    products.listByFood(
      needs.map(({ food }) => food),
      at,
    );

  function buy(needs, offers, reader) {
    const items = [];
    const missing = [];
    for (const need of sold(needs)) {
      const needed = toBuy(need);
      const found = choose(offers.get(need.food) ?? [], needed, reader);
      if (found) items.push({ ...found, needed, unit: FOODS[need.food].unit });
      else missing.push({ food: need.food, name: need.name });
    }
    return { items, missing };
  }

  /** The food on the plates, without what stays in the packs. Null when nobody sells one of the foods. */
  function costOf(needs, offers) {
    const wanted = sold(needs);
    if (!wanted.every(({ food }) => offers.has(food))) return null;
    const cheapest = (food) =>
      Math.min(...offers.get(food).map(({ priceCents, packAmount }) => priceCents / packAmount));
    return Math.round(sum(wanted, (need) => cheapest(need.food) * toBuy(need)));
  }

  const costPerPerson = (recipe, servings, offers) => {
    const cost = costOf(ingredientsFor(recipe, servings), offers);
    return cost === null ? null : Math.round(cost / servings.people);
  };

  return {
    async list({ meal, vegetarian }) {
      const found = [...BY_ID.values()].filter(
        (recipe) => (!meal || recipe.meal === meal) && (!vegetarian || recipe.vegetarian),
      );
      const offers = await offersFor(sold(found.flatMap((recipe) => ingredientsFor(recipe, ONE_PLATE))));
      return found.map((recipe) => ({ ...recipe, costCents: costPerPerson(recipe, ONE_PLATE, offers) }));
    },

    async get(id, { people, portion }) {
      const recipe = BY_ID.get(id);
      if (!recipe) throw notFound('The recipe');
      const all = ingredientsFor(recipe, { people, portion });
      return {
        ...recipe,
        people,
        portion,
        ingredients: sold(all),
        atHome: all.filter(({ atHome }) => atHome),
        nutrition: servingOf(recipe, portion),
        costCents: costPerPerson(recipe, { people, portion }, await offersFor(sold(all))),
      };
    },

    async basket(reader, { meals, at }) {
      const dishes = findMeals(meals);
      const needs = [...shoppingFor(dishes).values()];
      const offers = await offersFor(sold(needs), at);
      const { items, missing } = buy(needs, offers, reader);
      const costCents = costOf(needs, offers);
      const eatingOutCents = sum(dishes, ({ recipe, people }) => recipe.eatingOut.cents * people);
      return {
        items: items.map(({ product, quantity, needed, unit }) => {
          return { product, quantity, needed, left: quantity * product.packAmount - needed, unit };
        }),
        missing,
        atHome: needs.filter(({ atHome }) => atHome),
        goodsCents: sum(items, ({ cost }) => cost),
        costCents,
        eatingOutCents,
        savedCents: costCents === null ? null : eatingOutCents - costCents,
      };
    },
  };
}
