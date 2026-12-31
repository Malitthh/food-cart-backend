import { describe, expect, it } from 'vitest';
import { useWorld } from '../support/use-world.js';

const world = useWorld();
const DISH = { recipeId: 'baked-salmon', people: 2, portion: 'normal' };

/** Everything the dish needs, each in one pack of a kilo. */
async function stockedShop({ without = [] } = {}) {
  const { data: recipe } = await world.guest().get(`/recipes/${DISH.recipeId}`);
  const products = {};
  for (const { food } of recipe.ingredients.filter((need) => !without.includes(need.food))) {
    products[food] = await world.sell({ name: `Test ${food}`, food, packAmount: 1000, farmCents: 1000 });
  }
  return products;
}
const basket = async (meals = [DISH], at = world.home.id) =>
  (await world.guest().post('/menus/basket', { meals, at })).data;

describe('R14 from a menu to the basket', () => {
  it('puts enough of every fresh food in the basket, and names what to have at home', async () => {
    const products = await stockedShop();
    const { items, missing, atHome, goodsCents } = await basket();
    expect(items.map(({ product }) => product.id).sort()).toEqual(
      Object.values(products)
        .map(({ id }) => id)
        .sort(),
    );
    for (const { quantity, needed, left } of items) expect(quantity * 1000).toBe(needed + left);
    expect([missing, goodsCents]).toEqual([[], items.length * 1200]);
    expect(atHome.map(({ food }) => food)).toEqual(expect.arrayContaining(['olive-oil', 'salt']));
  });

  it('says what nobody sells, and does not invent a price for the plate', async () => {
    await stockedShop({ without: ['broccoli'] });
    const { missing, costCents, savedCents } = await basket();
    expect(missing).toEqual([{ food: 'broccoli', name: 'Broccoli' }]);
    expect([costCents, savedCents]).toEqual([null, null]);
  });

  it('compares the plate at home with the same number of plates in a restaurant', async () => {
    await stockedShop();
    const { costCents, eatingOutCents, savedCents, items } = await basket();
    const { data: recipe } = await world.guest().get(`/recipes/${DISH.recipeId}?people=2`);
    expect(eatingOutCents).toBe(recipe.eatingOut.cents * 2);
    expect(savedCents).toBe(eatingOutCents - costCents);
    // 1.2 cents for a gram in this shop.
    const eaten = items.reduce((sum, { needed }) => sum + needed * 1.2, 0);
    expect(Math.abs(costCents - eaten)).toBeLessThan(2);
    expect(recipe.eatingOut.url).toMatch(/^https:/);
  });

  it('takes the cheaper of two packs that are enough', async () => {
    const { salmon } = await stockedShop();
    const cheap = await world.sell({ name: 'Cheap', food: 'salmon', packAmount: 1000, farmCents: 900 });
    const found = (await basket()).items.map(({ product }) => product.id);
    expect([found.includes(cheap.id), found.includes(salmon.id)]).toEqual([true, false]);
  });

  it('becomes an order that remembers the dish', async () => {
    await stockedShop();
    const { items } = await basket();
    const customer = await world.as('customer');
    const lines = items.map(({ product, quantity }) => [product, quantity]);
    const { status, data } = await world.buy(customer, lines, { meals: [DISH] });
    expect(status).toBe(201);
    expect(data.meals).toMatchObject([{ ...DISH, name: 'Baked salmon with sweet potato and broccoli' }]);
  });

  it.each([
    ['no people', { people: 0 }],
    ['21 people', { people: 21 }],
    ['an unknown portion', { portion: 'huge' }],
    ['an unknown dish', { recipeId: 'no-such-dish' }],
  ])('refuses %s', async (_name, changes) => {
    const answer = await world.guest().post('/menus/basket', { meals: [{ ...DISH, ...changes }] });
    expect(answer.status).toBe(400);
  });

  it('grows the calories with the portion, not with the number of people', async () => {
    const kcal = async (query) =>
      (await world.guest().get(`/recipes/${DISH.recipeId}?${query}`)).data.nutrition.kcal;
    const normal = await kcal('people=2&portion=normal');
    expect(await kcal('people=8&portion=normal')).toBe(normal);
    expect(await kcal('people=2&portion=large')).toBeGreaterThan(normal * 1.25);
  });
});
