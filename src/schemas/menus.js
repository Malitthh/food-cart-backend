import { z } from 'zod';
import { MAX_PEOPLE, MEALS, PORTIONS } from '../rules/menus.js';
import { areUnique, id, list, numberInQuery, onlyTrue, text, whole } from './common.js';

const portion = z.enum(Object.keys(PORTIONS));
const recipeId = z.string().regex(/^[a-z-]{3,40}$/, 'This is not a recipe');
const people = whole(1, MAX_PEOPLE);
const meal = z.strictObject({ recipeId, people, portion });
/** Breakfast, lunch and dinner for four days. */
const MOST_MEALS = 12;

export const recipesQuery = z.strictObject({
  meal: z.enum(MEALS).optional(),
  vegetarian: onlyTrue,
});
export const servings = z.strictObject({
  people: numberInQuery(MAX_PEOPLE).default(2),
  portion: portion.default('normal'),
});
export const menuBasket = z.strictObject({
  meals: list(meal, 1, MOST_MEALS),
  at: id.nullable().default(null),
});
/** One number of people and one portion for the whole menu: that is how a family plans. */
export const savedMenu = z.strictObject({
  name: text(1, 40),
  recipeIds: list(recipeId, 1, MOST_MEALS).refine(areUnique, 'List each dish once'),
  people,
  portion,
});
/** What the customer wants to cook. It stays with the order, so the recipes are easy to find again. */
export const orderMeals = list(meal, 0, MOST_MEALS).default([]);
