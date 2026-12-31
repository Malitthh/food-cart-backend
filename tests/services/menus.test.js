import { describe, expect, it } from 'vitest';
import { idOf, useShop } from '../support/shop.js';

const shop = useShop();
const DISH = { recipeId: 'baked-salmon', people: 2, portion: 'normal' };
const recipeFor = (changes) => shop.services.menus.get(DISH.recipeId, { ...DISH, ...changes });
const basket = () => shop.services.menus.basket(undefined, { meals: [DISH], at: idOf(shop.home) });

/** Everything the dish needs, each in one pack of a kilo. */
async function stockTheShop({ without = [] } = {}) {
  const products = {};
  for (const { food } of (await recipeFor()).ingredients.filter((need) => !without.includes(need.food))) {
    products[food] = await shop.sell({ name: `Test ${food}`, food, packAmount: 1000, farmCents: 1000 });
  }
  return products;
}
const idsIn = ({ items }) => items.map(({ product }) => idOf(product));

describe('R14 from a menu to the basket', () => {
  it('puts enough of every fresh food in the basket, and names what to have at home', async () => {
    const products = await stockTheShop();
    const found = await basket();
    expect(idsIn(found).sort()).toEqual(Object.values(products).map(idOf).sort());
    for (const { quantity, needed, left } of found.items) expect(quantity * 1000).toBe(needed + left);
    expect([found.missing, found.goodsCents]).toEqual([[], found.items.length * 1200]);
    const atHome = found.atHome.map(({ food }) => food);
    expect(atHome).toEqual(expect.arrayContaining(['olive-oil', 'salt']));
  });

  it('says what nobody sells, and does not invent a price for the plate', async () => {
    await stockTheShop({ without: ['broccoli'] });
    const { missing, costCents, savedCents } = await basket();
    expect(missing).toEqual([{ food: 'broccoli', name: 'Broccoli' }]);
    expect([costCents, savedCents]).toEqual([null, null]);
  });

  it('compares the plate at home with the same number of plates in a restaurant', async () => {
    await stockTheShop();
    const { costCents, eatingOutCents, savedCents, items } = await basket();
    expect(eatingOutCents).toBe((await recipeFor()).eatingOut.cents * 2);
    expect(savedCents).toBe(eatingOutCents - costCents);
    // 1.2 cents for a gram in this shop.
    const eaten = items.reduce((sum, { needed }) => sum + needed * 1.2, 0);
    expect(Math.abs(costCents - eaten)).toBeLessThan(2);
  });

  it('takes the cheaper of two packs that are enough', async () => {
    const { salmon } = await stockTheShop();
    const cheap = await shop.sell({ name: 'Cheap', food: 'salmon', packAmount: 1000, farmCents: 900 });
    const found = idsIn(await basket());
    expect([found.includes(idOf(cheap)), found.includes(idOf(salmon))]).toEqual([true, false]);
  });

  it('becomes an order that remembers the dish', async () => {
    await stockTheShop();
    const lines = (await basket()).items.map(({ product, quantity }) => [product, quantity]);
    const { meals } = await shop.buy(await shop.as('customer'), lines, { meals: [DISH] });
    expect(meals).toMatchObject([{ ...DISH, name: 'Baked salmon with sweet potato and broccoli' }]);
  });

  it('grows the calories with the portion, not with the number of people', async () => {
    const kcal = async (changes) => (await recipeFor(changes)).nutrition.kcal;
    const normal = await kcal();
    expect(await kcal({ people: 8 })).toBe(normal);
    expect(await kcal({ portion: 'large' })).toBeGreaterThan(normal * 1.25);
  });
});
