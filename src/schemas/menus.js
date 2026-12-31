import { z } from 'zod';
import { MAX_PEOPLE, MEALS, PORTIONS } from '../rules/menus.js';
import { id, numberInQuery, onlyTrue } from './common.js';

const portion = z.enum(Object.keys(PORTIONS));
const meal = z.strictObject({
  recipeId: z.string().regex(/^[a-z-]{3,40}$/, 'This is not a recipe'),
  people: z.int().min(1).max(MAX_PEOPLE),
  portion,
});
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
  meals: z.array(meal).min(1).max(MOST_MEALS),
  at: id.nullable().default(null),
});
/** What the customer wants to cook. It stays with the order, so the recipes are easy to find again. */
export const orderMeals = z.array(meal).max(MOST_MEALS).default([]);
