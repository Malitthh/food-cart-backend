import { describe, expect, it } from 'vitest';
import { EATING_OUT } from '../../src/data/eating-out.js';
import { RECIPES } from '../../src/data/recipes/index.js';
import { FOODS, nutritionOf } from '../../src/rules/foods.js';
import { factsOf, ingredientsFor, packsFor, servingOf, shoppingFor, toBuy } from '../../src/rules/menus.js';

const per100 = (food) => nutritionOf([{ food, amount: 100 }]);
const recipeOf = (...ingredients) => ({ ingredients });

describe('R14 the values on the labels', () => {
  // Protein and carbohydrate give about 4 kcal for each gram, fat about 9. Fibre gives less, so there is some room.
  // The food table counts the minerals in baking powder as carbohydrate, but they give hardly any energy.
  const foods = Object.keys(FOODS).filter((food) => food !== 'baking-powder');
  it.each(foods)('%s: the calories fit its fat, protein and carbohydrate', (food) => {
    const { kcal, kj, protein, fat, carbs, saturated, sugars, fibre } = per100(food);
    const most = 4 * protein + 9 * fat + 4 * carbs;
    const least = most - 4 * (fibre ?? 0);
    expect(kcal).toBeGreaterThan(least * 0.8 - 5);
    expect(kcal).toBeLessThan(most * 1.15 + 5);
    expect(Math.abs(kj / 4.184 - kcal)).toBeLessThan(kcal * 0.03 + 2);
    expect(saturated ?? 0).toBeLessThanOrEqual(fat);
    expect(sugars ?? 0).toBeLessThanOrEqual(carbs + 0.5);
  });

  it('agree with the values that USDA prints for a banana and for olive oil', () => {
    expect(per100('banana')).toMatchObject({ kcal: 89, protein: 1.1, carbs: 22.8 });
    expect(per100('olive-oil').fat).toBeCloseTo(100, 0);
  });
});

describe('R14 every recipe', () => {
  it.each(RECIPES.map((recipe) => [recipe.id, recipe]))(
    '%s can be cooked as it is written',
    (_id, recipe) => {
      const foods = recipe.ingredients.map(([food]) => food);
      expect(foods.filter((food) => !FOODS[food])).toEqual([]);
      expect(new Set(foods).size).toBe(foods.length);
      expect(recipe.steps.length).toBeGreaterThan(2);
      expect(EATING_OUT[recipe.eatingOut].cents).toBeGreaterThan(0);
      const { kcal } = servingOf(recipe);
      expect(kcal).toBeGreaterThan(200);
      expect(kcal).toBeLessThan(1000);
    },
  );

  it('gives a choice for every meal, also without meat and fish', () => {
    for (const meal of ['breakfast', 'lunch', 'dinner']) {
      const own = RECIPES.filter((recipe) => recipe.meal === meal);
      expect(own.length).toBeGreaterThan(2);
      expect(own.some((recipe) => factsOf(recipe).vegetarian)).toBe(true);
    }
  });

  it('names meat and allergens by itself', () => {
    expect(factsOf(recipeOf(['salmon', 100], ['milk', 50]))).toEqual({
      vegetarian: false,
      contains: ['fish', 'milk'],
    });
    expect(factsOf(recipeOf(['banana', 100]))).toEqual({ vegetarian: true, contains: [] });
  });
});

describe('R14 the right amount for the table', () => {
  const amount = (recipe, people, portion) => ingredientsFor(recipe, { people, portion })[0].amount;

  it.each([
    [1, 'normal', 100],
    [4, 'normal', 400],
    [4, 'small', 300],
    [4, 'large', 520],
    [1, 'small', 75],
  ])('for %i people with a %s portion', (people, portion, expected) => {
    expect(amount(recipeOf(['pumpkin', 100]), people, portion)).toBe(expected);
  });

  it('is never less than the recipe asks', () => {
    for (const recipe of RECIPES) {
      for (const [index, [, forOne]] of recipe.ingredients.entries()) {
        const { amount: found } = ingredientsFor(recipe, { people: 3, portion: 'small' })[index];
        expect(found).toBeGreaterThanOrEqual(forOne * 3 * 0.75 - 1e-6);
      }
    }
  });

  it('adds up the dishes before it counts packs, and pays for the peel', () => {
    const onions = { recipe: recipeOf(['onion', 60]), people: 2, portion: 'normal' };
    const need = shoppingFor([onions, onions]).get('onion');
    expect(need.amount).toBe(240);
    expect(toBuy(need)).toBe(Math.ceil(240 / FOODS.onion.edible));
  });

  it.each([
    [999, 1000, 1],
    [1000, 1000, 1],
    [1001, 1000, 2],
  ])('%i g from packs of %i g is %i pack(s)', (needed, pack, expected) => {
    expect(packsFor(needed, pack)).toBe(expected);
  });
});
